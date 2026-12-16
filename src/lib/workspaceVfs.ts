import {
  deduplicateFileContent,
  ensureCanonicalFileExtension,
  GenesisProjectFile,
} from '@/lib/genesisDirectEngine';
import type { GenesisDynamicPlan } from '@/lib/genesisPlanner';

export interface FileSearchReplacePatch {
  search: string;
  replace: string;
}

export interface PatchApplyResult {
  ok: boolean;
  path: string;
  file?: GenesisProjectFile;
  appliedCount: number;
  error?: string;
}

export interface WorkspaceCheckpoint {
  id: string;
  projectId: string;
  label: string;
  createdAt: string;
  fileCount: number;
  files: GenesisProjectFile[];
  planSummary?: string;
  routes?: string[];
}

function inferLanguage(cleanPath: string): string {
  const lower = cleanPath.toLowerCase();
  if (lower.endsWith('.html')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.sql')) return 'sql';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.tsx')) return 'tsx';
  if (lower.endsWith('.ts')) return 'typescript';
  if (lower.endsWith('.jsx')) return 'jsx';
  if (lower.endsWith('.js')) return 'javascript';
  if (lower.endsWith('.md')) return 'markdown';
  return 'text';
}

function normalizeForLooseMatch(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
}

/**
 * Structured Workspace Virtual File System (`workspaceVfs`).
 * Supports atomic reads, writes, surgical search/replace diff patching,
 * IndexedDB project persistence, version checkpoints, and local disk sync.
 */
export class WorkspaceVfs {
  private files = new Map<string, GenesisProjectFile>();

  constructor(initialFiles: GenesisProjectFile[] = []) {
    this.loadFiles(initialFiles);
  }

  private normalizePath(rawPath: string, content = ''): string {
    return ensureCanonicalFileExtension(rawPath, content);
  }

  loadFiles(files: GenesisProjectFile[]): void {
    this.files.clear();
    for (const f of files || []) {
      if (!f || !f.path) continue;
      this.writeFile(f.path, f.content || '', f.language);
    }
  }

  listFiles(): GenesisProjectFile[] {
    return Array.from(this.files.values()).map(f => ({ ...f }));
  }

  listPaths(): string[] {
    return Array.from(this.files.values()).map(f => f.path);
  }

  hasFile(rawPath: string): boolean {
    const clean = this.normalizePath(rawPath);
    return this.files.has(clean.toLowerCase());
  }

  readFile(rawPath: string): GenesisProjectFile | null {
    const clean = this.normalizePath(rawPath);
    const found = this.files.get(clean.toLowerCase());
    return found ? { ...found } : null;
  }

  writeFile(rawPath: string, content: string, language?: string): GenesisProjectFile {
    const cleanPath = this.normalizePath(rawPath, content);
    const deduped = deduplicateFileContent(content, cleanPath);
    const record: GenesisProjectFile = {
      path: cleanPath,
      content: deduped,
      language: language || inferLanguage(cleanPath),
    };
    this.files.set(cleanPath.toLowerCase(), record);
    return { ...record };
  }

  deleteFile(rawPath: string): boolean {
    const clean = this.normalizePath(rawPath);
    return this.files.delete(clean.toLowerCase());
  }

  /**
   * Targeted search-and-replace diff patcher.
   * Performs exact match first, then line-trimmed whitespace-tolerant match if needed.
   */
  patchFile(rawPath: string, patches: FileSearchReplacePatch[]): PatchApplyResult {
    const cleanPath = this.normalizePath(rawPath);
    const existing = this.files.get(cleanPath.toLowerCase());
    if (!existing) {
      return {
        ok: false,
        path: cleanPath,
        appliedCount: 0,
        error: `Cannot patch "${cleanPath}": file does not exist in workspace VFS.`,
      };
    }

    if (!patches || patches.length === 0) {
      return { ok: true, path: cleanPath, file: { ...existing }, appliedCount: 0 };
    }

    let nextContent = existing.content.replace(/\r\n/g, '\n');
    let appliedCount = 0;

    for (const p of patches) {
      const searchNorm = (p.search || '').replace(/\r\n/g, '\n');
      const replaceNorm = (p.replace || '').replace(/\r\n/g, '\n');

      if (!searchNorm) continue;

      if (nextContent.includes(searchNorm)) {
        nextContent = nextContent.replace(searchNorm, () => replaceNorm);
        appliedCount++;
        continue;
      }

      // Whitespace-tolerant line-window match fallback
      const contentLines = nextContent.split('\n');
      const searchLines = searchNorm.trim().split('\n');
      let matchedStart = -1;

      if (searchLines.length > 0 && contentLines.length >= searchLines.length) {
        const normalizedSearch = searchLines.map(l => normalizeForLooseMatch(l));
        for (let i = 0; i <= contentLines.length - searchLines.length; i++) {
          let allMatch = true;
          for (let j = 0; j < searchLines.length; j++) {
            if (normalizeForLooseMatch(contentLines[i + j]) !== normalizedSearch[j]) {
              allMatch = false;
              break;
            }
          }
          if (allMatch) {
            matchedStart = i;
            break;
          }
        }
      }

      if (matchedStart !== -1) {
        const before = contentLines.slice(0, matchedStart);
        const after = contentLines.slice(matchedStart + searchLines.length);
        nextContent = [...before, replaceNorm, ...after].join('\n');
        appliedCount++;
      } else {
        return {
          ok: false,
          path: cleanPath,
          appliedCount,
          error: `Search block not found in "${cleanPath}": "${searchNorm.slice(0, 80)}..."`,
        };
      }
    }

    const updated = this.writeFile(cleanPath, nextContent, existing.language);
    return {
      ok: true,
      path: cleanPath,
      file: updated,
      appliedCount,
    };
  }

  getSnapshot(): GenesisProjectFile[] {
    return this.listFiles();
  }
}

/**
 * Parses `===PATCH: <path>===` blocks containing `<<<SEARCH ... ===REPLACE ... >>>` hunks
 * from LLM patch responses.
 */
export function extractFilePatchesFromOutput(text: string): Array<{ path: string; patches: FileSearchReplacePatch[] }> {
  if (!text) return [];
  const results: Array<{ path: string; patches: FileSearchReplacePatch[] }> = [];

  const patchBlockRegex = /===PATCH:\s*([^\n\r=]+?)\s*===[\r\n]+([\s\S]*?)(?=(?:===END_PATCH===|===PATCH:|===FILE:|$))/gi;
  let blockMatch: RegExpExecArray | null;
  while ((blockMatch = patchBlockRegex.exec(text)) !== null) {
    const rawPath = blockMatch[1].trim();
    const body = blockMatch[2] || '';
    const patches: FileSearchReplacePatch[] = [];

    const hunkRegex = /<<<SEARCH\s*\r?\n([\s\S]*?)\r?\n===REPLACE\s*\r?\n([\s\S]*?)\r?\n>>>/g;
    let hunkMatch: RegExpExecArray | null;
    while ((hunkMatch = hunkRegex.exec(body)) !== null) {
      patches.push({
        search: hunkMatch[1],
        replace: hunkMatch[2],
      });
    }

    if (rawPath && patches.length > 0) {
      results.push({
        path: ensureCanonicalFileExtension(rawPath),
        patches,
      });
    }
  }

  return results;
}

// ==========================================
// IndexedDB + LocalStorage Checkpoint Store
// ==========================================
const VFS_IDB_NAME = 'averia_vfs_vault';
const VFS_IDB_CHECKPOINTS = 'checkpoints';
const VFS_IDB_FILES = 'vfs_projects';
const CHECKPOINT_LS_PREFIX = 'averia.vfs.checkpoints.v1.';
const FILES_LS_PREFIX = 'averia.vfs.files.v1.';
const MAX_CHECKPOINTS_PER_PROJECT = 20;

function openVfsDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(VFS_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(VFS_IDB_CHECKPOINTS)) {
          db.createObjectStore(VFS_IDB_CHECKPOINTS);
        }
        if (!db.objectStoreNames.contains(VFS_IDB_FILES)) {
          db.createObjectStore(VFS_IDB_FILES);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openVfsDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(storeName: string, key: string, value: any): Promise<boolean> {
  const db = await openVfsDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function persistVfsProjectState(projectId: string, files: GenesisProjectFile[]): Promise<void> {
  if (!projectId) return;
  const cleanFiles = files.map(f => ({
    ...f,
    path: ensureCanonicalFileExtension(f.path, f.content),
  }));
  const wroteIdb = await idbPut(VFS_IDB_FILES, projectId, cleanFiles);
  if (!wroteIdb && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${FILES_LS_PREFIX}${projectId}`, JSON.stringify(cleanFiles));
    } catch {}
  }
}

export async function loadVfsProjectState(projectId: string): Promise<GenesisProjectFile[]> {
  if (!projectId) return [];
  const fromIdb = await idbGet<GenesisProjectFile[]>(VFS_IDB_FILES, projectId);
  if (Array.isArray(fromIdb) && fromIdb.length > 0) {
    return fromIdb;
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`${FILES_LS_PREFIX}${projectId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
  }
  return [];
}

export async function listCheckpoints(projectId: string): Promise<WorkspaceCheckpoint[]> {
  if (!projectId) return [];
  const fromIdb = await idbGet<WorkspaceCheckpoint[]>(VFS_IDB_CHECKPOINTS, projectId);
  if (Array.isArray(fromIdb)) return fromIdb;

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`${CHECKPOINT_LS_PREFIX}${projectId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
  }
  return [];
}

function assertSyncSafeFiles(files: GenesisProjectFile[]): void {
  const Babel = typeof globalThis !== 'undefined' ? (globalThis as any).Babel : null;
  for (const f of files) {
    const clean = ensureCanonicalFileExtension(f.path, f.content);
    const lower = clean.toLowerCase();
    if (lower.endsWith('.json')) {
      try {
        JSON.parse(f.content || '');
      } catch (err: any) {
        throw new Error(`Sync blocked: invalid JSON in ${clean} (${err?.message || 'parse error'})`);
      }
    } else if (Babel && typeof Babel.transform === 'function' && /\.(js|jsx|ts|tsx)$/i.test(lower) && !lower.endsWith('.d.ts')) {
      try {
        Babel.transform(f.content || '', {
          presets: [['react', { runtime: 'classic' }], 'typescript'],
          filename: clean,
        });
      } catch (err: any) {
        throw new Error(`Sync blocked: Babel syntax/truncation error in ${clean} (${err?.message || 'syntax error'})`);
      }
    }
  }
}

export async function saveCheckpoint(params: {
  projectId: string;
  label: string;
  files: GenesisProjectFile[];
  plan?: GenesisDynamicPlan | null;
}): Promise<WorkspaceCheckpoint> {
  assertSyncSafeFiles(params.files);
  const checkpoint: WorkspaceCheckpoint = {
    id: `chk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    projectId: params.projectId,
    label: params.label,
    createdAt: new Date().toISOString(),
    fileCount: params.files.length,
    files: params.files.map(f => ({
      path: ensureCanonicalFileExtension(f.path, f.content),
      content: f.content,
      language: f.language || inferLanguage(f.path),
    })),
    planSummary: params.plan?.summary,
    routes: params.plan?.manifest?.routes?.map(r => r.route),
  };

  const existing = await listCheckpoints(params.projectId);
  const next = [checkpoint, ...existing].slice(0, MAX_CHECKPOINTS_PER_PROJECT);

  const savedIdb = await idbPut(VFS_IDB_CHECKPOINTS, params.projectId, next);
  if (!savedIdb && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${CHECKPOINT_LS_PREFIX}${params.projectId}`, JSON.stringify(next));
    } catch {}
  }
  await persistVfsProjectState(params.projectId, checkpoint.files);
  return checkpoint;
}

export async function restoreCheckpoint(
  projectId: string,
  checkpointId: string
): Promise<WorkspaceCheckpoint | null> {
  const all = await listCheckpoints(projectId);
  const target = all.find(c => c.id === checkpointId);
  if (!target) return null;
  await persistVfsProjectState(projectId, target.files);
  return target;
}

async function writeSingleFileToDirectory(
  rootHandle: FileSystemDirectoryHandle,
  filePath: string,
  content: string
): Promise<void> {
  const canonicalPath = ensureCanonicalFileExtension(filePath, content);
  const parts = canonicalPath.replace(/^[\\\/]+/, '').split(/[\\\/]+/).filter(Boolean);
  if (parts.length === 0) return;

  let currentDir = rootHandle;
  for (let i = 0; i < parts.length - 1; i++) {
    currentDir = await currentDir.getDirectoryHandle(parts[i], { create: true });
  }
  const fileName = parts[parts.length - 1];
  const fileHandle = await currentDir.getFileHandle(fileName, { create: true });
  const writable = await (fileHandle as any).createWritable();
  await writable.write(content);
  await writable.close();
}

/**
 * Syncs all verified VFS files to an attached local folder via File System Access API.
 * If `bundledPreviewHtml` is provided, writes it to `index.html` so opening locally works offline.
 */
export async function syncVfsToLocalFolder(
  rootHandle: FileSystemDirectoryHandle,
  files: GenesisProjectFile[],
  bundledPreviewHtml?: string
): Promise<string[]> {
  assertSyncSafeFiles(files);
  const written: string[] = [];
  for (const f of files) {
    const canonical = ensureCanonicalFileExtension(f.path, f.content);
    const contentToWrite = canonical === 'index.html' && bundledPreviewHtml
      ? bundledPreviewHtml
      : f.content;
    await writeSingleFileToDirectory(rootHandle, canonical, contentToWrite);
    written.push(canonical);
  }
  if (bundledPreviewHtml && !written.includes('index.html')) {
    await writeSingleFileToDirectory(rootHandle, 'index.html', bundledPreviewHtml);
    written.push('index.html');
  }
  return written;
}

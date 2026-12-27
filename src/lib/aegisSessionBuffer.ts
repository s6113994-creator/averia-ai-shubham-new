import { filterErrorMessagesFromHistory, stripThinkBlocksFromText } from '@/services/aegisProvider';

export interface SessionBufferMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface SessionBufferFile {
  path: string;
  content: string;
}

export interface ActiveSessionBuffer {
  chatId: string | null;
  messages: SessionBufferMessage[];
  projectFolderName: string | null;
  fileTree: string[];
  files: Record<string, string>;
  updatedAt: number;
}

function normalizePath(rawPath: string): string {
  return (rawPath || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

function buildFileTree(filePaths: string[]): string[] {
  const dirs = new Set<string>();
  const normalized = Array.from(new Set(filePaths.map(normalizePath).filter(Boolean))).sort();
  for (const fp of normalized) {
    const parts = fp.split('/');
    for (let i = 1; i < parts.length; i++) {
      dirs.add(`${parts.slice(0, i).join('/')}/`);
    }
  }
  return [...Array.from(dirs).sort(), ...normalized];
}

let activeSessionBuffer: ActiveSessionBuffer = {
  chatId: null,
  messages: [],
  projectFolderName: null,
  fileTree: [],
  files: {},
  updatedAt: Date.now(),
};

/**
 * Returns a snapshot of the active chat's in-memory session buffer.
 */
export function getActiveSessionBuffer(): ActiveSessionBuffer {
  return {
    chatId: activeSessionBuffer.chatId,
    messages: activeSessionBuffer.messages.map(m => ({ ...m })),
    projectFolderName: activeSessionBuffer.projectFolderName,
    fileTree: [...activeSessionBuffer.fileTree],
    files: { ...activeSessionBuffer.files },
    updatedAt: activeSessionBuffer.updatedAt,
  };
}

/**
 * Clears the temporary session buffer when the user switches or closes a chat.
 */
export function resetSessionBuffer(nextChatId: string | null = null): void {
  activeSessionBuffer = {
    chatId: nextChatId,
    messages: [],
    projectFolderName: null,
    fileTree: [],
    files: {},
    updatedAt: Date.now(),
  };
}

/**
 * Hydrates the active session buffer immediately on chat open or reload so the
 * selected model instantly knows the full chat history and complete project files.
 */
export function hydrateSessionBuffer(params: {
  chatId: string | null;
  messages?: SessionBufferMessage[];
  projectFolderName?: string | null;
  files?: SessionBufferFile[];
}): ActiveSessionBuffer {
  const nextFiles: Record<string, string> = {};
  if (params.files) {
    for (const f of params.files) {
      const clean = normalizePath(f.path);
      if (clean) {
        nextFiles[clean] = f.content || '';
      }
    }
  }
  const filePaths = Object.keys(nextFiles);
  activeSessionBuffer = {
    chatId: params.chatId,
    messages: (params.messages || [])
      .filter(m => m && (m.role === 'user' || m.role === 'assistant'))
      .map(m => ({ role: m.role, content: String(m.content || '') })),
    projectFolderName: params.projectFolderName ?? activeSessionBuffer.projectFolderName ?? null,
    fileTree: buildFileTree(filePaths),
    files: nextFiles,
    updatedAt: Date.now(),
  };
  return getActiveSessionBuffer();
}

/**
 * Keeps the chat message history live-synced inside the active session buffer.
 */
export function syncSessionMessages(messages: SessionBufferMessage[], chatId?: string | null): void {
  if (chatId !== undefined && chatId !== activeSessionBuffer.chatId) {
    activeSessionBuffer.chatId = chatId;
  }
  activeSessionBuffer.messages = (messages || [])
    .filter(m => m && (m.role === 'user' || m.role === 'assistant'))
    .map(m => ({ role: m.role, content: String(m.content || '') }));
  activeSessionBuffer.updatedAt = Date.now();
}

/**
 * Live-syncs a single created, edited, or fixed file into the active session buffer.
 */
export function syncSessionFile(filePath: string, content: string): void {
  const clean = normalizePath(filePath);
  if (!clean) return;
  activeSessionBuffer.files[clean] = content;
  activeSessionBuffer.fileTree = buildFileTree(Object.keys(activeSessionBuffer.files));
  activeSessionBuffer.updatedAt = Date.now();
}

/**
 * Live-syncs the complete set of project files into the active session buffer.
 */
export function syncSessionFiles(files: SessionBufferFile[], projectFolderName?: string | null): void {
  const nextFiles: Record<string, string> = {};
  for (const f of files || []) {
    const clean = normalizePath(f.path);
    if (clean) {
      nextFiles[clean] = f.content || '';
    }
  }
  activeSessionBuffer.files = nextFiles;
  activeSessionBuffer.fileTree = buildFileTree(Object.keys(nextFiles));
  if (projectFolderName !== undefined) {
    activeSessionBuffer.projectFolderName = projectFolderName;
  }
  activeSessionBuffer.updatedAt = Date.now();
}

/**
 * Extracts target file paths referenced inside a user prompt or Sandpack/compiler error trace.
 */
export function extractMentionedFilePaths(prompt: string, existingPaths: string[]): string[] {
  if (!prompt || existingPaths.length === 0) return [];
  const lowerPrompt = prompt.toLowerCase();
  const normalizedExisting = existingPaths.map(normalizePath).filter(Boolean);
  const matched = new Set<string>();

  for (const fp of normalizedExisting) {
    const lowerFp = fp.toLowerCase();
    const baseName = fp.split('/').pop()?.toLowerCase() || '';
    const stem = baseName.replace(/\.(tsx|ts|jsx|js|css|html|json)$/i, '');

    if (lowerPrompt.includes(lowerFp) || (baseName && lowerPrompt.includes(`/${baseName}`))) {
      matched.add(fp);
      continue;
    }
    if (baseName && new RegExp(`\\b${escapeRegExp(baseName)}\\b`, 'i').test(prompt)) {
      matched.add(fp);
      continue;
    }
    // Match component/file stem (at least 4 chars, avoiding generic names like "app" or "index")
    if (
      stem.length >= 4 &&
      !/^(app|index|main|page|utils|types|styles|data)$/i.test(stem) &&
      new RegExp(`\\b${escapeRegExp(stem)}\\b`, 'i').test(prompt)
    ) {
      matched.add(fp);
    }
  }

  // Fallback heuristics for common prompt targets when no exact path was named
  if (matched.size === 0) {
    if (/\b(route|routing|nav|navbar|sidebar|menu|header|footer|layout|tab|page)\b/i.test(prompt)) {
      for (const fp of normalizedExisting) {
        if (/(^|\/)(App|Layout|Header|Navbar|Sidebar|Navigation|Footer|Router)\.(tsx|jsx|ts|js)$/i.test(fp)) {
          matched.add(fp);
        }
      }
    }
    if (/\b(style|color|theme|font|tailwind|css|dark mode|light mode)\b/i.test(prompt)) {
      for (const fp of normalizedExisting) {
        if (/\.(css)$/i.test(fp) || /(^|\/)App\.(tsx|jsx)$/i.test(fp)) {
          matched.add(fp);
        }
      }
    }
  }

  return Array.from(matched);
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function resolveRelativeOrAliasImport(fromPath: string, spec: string): string {
  if (spec.startsWith('@/')) return `src/${spec.slice(2)}`;
  const baseParts = fromPath.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (baseParts.length > 0) baseParts.pop();
    } else {
      baseParts.push(seg);
    }
  }
  return baseParts.join('/');
}

/**
 * Resolves directly imported local files for one or more target files so the model
 * sees real types, props, hooks, and exports when editing or fixing code.
 */
export function extractLocalImportedDependencies(
  targetPaths: string[],
  filesMap: Record<string, string>
): string[] {
  const allPaths = Object.keys(filesMap);
  const lowerToCanonical = new Map<string, string>();
  for (const fp of allPaths) {
    lowerToCanonical.set(fp.toLowerCase(), fp);
  }

  const targetSet = new Set(targetPaths.map(normalizePath));
  const deps = new Set<string>();

  for (const tp of targetPaths) {
    const cleanTp = normalizePath(tp);
    const code = filesMap[cleanTp] || '';
    if (!code) continue;

    for (const match of code.matchAll(/(?:import|export)\s+(?:type\s+)?[\s\S]*?from\s+['"]([^'"]+)['"]/g)) {
      const spec = (match[1] || '').trim();
      if (!spec.startsWith('./') && !spec.startsWith('../') && !spec.startsWith('@/')) continue;
      const resolved = resolveRelativeOrAliasImport(cleanTp, spec).toLowerCase();
      const candidates = [
        resolved,
        `${resolved}.tsx`,
        `${resolved}.ts`,
        `${resolved}.jsx`,
        `${resolved}.js`,
        `${resolved}.css`,
        `${resolved}/index.tsx`,
        `${resolved}/index.ts`,
      ];
      for (const c of candidates) {
        const hit = lowerToCanonical.get(c);
        if (hit && !targetSet.has(hit)) {
          deps.add(hit);
          break;
        }
      }
    }
  }

  return Array.from(deps);
}

export interface SessionContextBundle {
  projectFolderName: string | null;
  chatHistory: SessionBufferMessage[];
  fileTree: string[];
  fileTreeText: string;
  targetFilePaths: string[];
  targetFiles: SessionBufferFile[];
  dependencyFiles: SessionBufferFile[];
  promptContextBlock: string;
}

/**
 * Automatically extracts relevant chat history, full project file tree, target file(s)
 * full source code, and directly imported dependencies from the active in-memory session buffer.
 */
export function buildSessionContextForPrompt(
  userPrompt: string,
  options?: {
    explicitTargetPaths?: string[];
    maxHistoryMessages?: number;
    maxFallbackFiles?: number;
  }
): SessionContextBundle {
  const buf = activeSessionBuffer;
  const allFilePaths = Object.keys(buf.files).sort();
  const maxHistory = options?.maxHistoryMessages ?? 12;
  const maxFallbackFiles = options?.maxFallbackFiles ?? 4;

  const cleanedHistory = filterErrorMessagesFromHistory(buf.messages)
    .map(m => ({
      role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: m.role === 'assistant' ? stripThinkBlocksFromText(m.content) : m.content,
    }))
    .filter(m => m.content.trim().length > 0)
    .slice(-maxHistory);

  const explicitTargets = (options?.explicitTargetPaths || [])
    .map(normalizePath)
    .filter(fp => fp && fp in buf.files);

  const mentionedTargets = extractMentionedFilePaths(userPrompt, allFilePaths);
  const targetSet = new Set<string>([...explicitTargets, ...mentionedTargets]);

  // Fallback to src/App.tsx and key entry files if no specific target file was mentioned
  if (targetSet.size === 0 && allFilePaths.length > 0) {
    const entryCandidates = allFilePaths.filter(fp =>
      /(^|\/)(App|main|index)\.(tsx|jsx|ts|js)$/i.test(fp)
    );
    const chosen = entryCandidates.length > 0 ? entryCandidates : allFilePaths.slice(0, maxFallbackFiles);
    for (const fp of chosen.slice(0, maxFallbackFiles)) {
      targetSet.add(fp);
    }
  }

  const targetFilePaths = Array.from(targetSet);
  const depPaths = extractLocalImportedDependencies(targetFilePaths, buf.files);

  const targetFiles: SessionBufferFile[] = targetFilePaths.map(fp => ({
    path: fp,
    content: buf.files[fp] || '',
  }));

  const dependencyFiles: SessionBufferFile[] = depPaths.map(fp => ({
    path: fp,
    content: buf.files[fp] || '',
  }));

  const fileTreeText = buf.fileTree.length > 0
    ? buf.fileTree.map(p => (p.endsWith('/') ? `- ${p}` : `- ${p}`)).join('\n')
    : '(empty workspace)';

  const sections: string[] = [];
  if (allFilePaths.length > 0) {
    sections.push(
      `[Active Project Folder: ${buf.projectFolderName || 'Averia Studio'}]\nComplete File Tree (${allFilePaths.length} files):\n${fileTreeText}`
    );
  }
  if (targetFiles.length > 0) {
    sections.push(
      `[Target File(s) — Full Source Code]\n${targetFiles
        .map(f => `=== ${f.path} ===\n\`\`\`\n${f.content}\n\`\`\``)
        .join('\n\n')}`
    );
  }
  if (dependencyFiles.length > 0) {
    sections.push(
      `[Directly Imported Dependencies — Full Source Code]\n${dependencyFiles
        .map(f => `=== ${f.path} ===\n\`\`\`\n${f.content}\n\`\`\``)
        .join('\n\n')}`
    );
  }

  return {
    projectFolderName: buf.projectFolderName,
    chatHistory: cleanedHistory,
    fileTree: [...buf.fileTree],
    fileTreeText,
    targetFilePaths,
    targetFiles,
    dependencyFiles,
    promptContextBlock: sections.join('\n\n'),
  };
}

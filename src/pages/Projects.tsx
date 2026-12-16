import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FolderOpen, Search, Plus, FileCode, ArrowUpRight, RefreshCw, FileText, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Layout } from '@/components/layout/Layout';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useAuth } from '@/hooks/useAuth';
import { useScope } from '@/lib/scope';
import {
  loadScopedProjects,
  getConversationFolderMeta,
  getStoredFolderHandle,
  saveStoredFolderHandle,
  listFolderDirectoryEntries,
  persistScopedProject,
  deleteScopedProject,
  type ScopedProjectRecord,
} from '@/lib/averiaChat';
import { toast } from 'sonner';

type ProjectFilter = 'all' | 'recent' | 'published';

function sanitizeProjectDescription(raw?: string | null): string {
  if (!raw) return 'Open this project to continue working.';
  const str = raw.trim();
  // Strip raw HTML dumps
  if (/^<!DOCTYPE html/i.test(str) || /^<html/i.test(str) || str.includes('</html>')) {
    return 'Full-stack web application with responsive layout and interactive components.';
  }
  // Clean noisy "Local folder (13 entries): file1, file2..." dump strings
  const folderMatch = str.match(/Local folder workspace:\s*(.+)/i);
  if (folderMatch) return `Workspace folder "${folderMatch[1]}".`;
  const entriesMatch = str.match(/Local folder \((\d+) entries\):/i);
  if (entriesMatch) return `Workspace folder with ${entriesMatch[1]} project files.`;
  // Clean raw code fences
  if (str.startsWith('```')) {
    return 'Source code and modules generated with Averia AI.';
  }
  return str.length > 180 ? `${str.slice(0, 180)}…` : str;
}

function extractProjectFilesMeta(project: ScopedProjectRecord): {
  folderName: string | null;
  folderKey: string | null;
  convId: string | null;
  files: string[];
  fileCount: number;
} {
  const meta = (project.metadata || {}) as Record<string, unknown>;
  const convId = typeof meta.conversation_id === 'string' ? meta.conversation_id : null;
  const convMeta = getConversationFolderMeta(convId);
  const folderName =
    (typeof meta.folder_name === 'string' && meta.folder_name.trim()) ||
    convMeta?.folderName ||
    null;
  const folderKey =
    (typeof meta.folder_handle_key === 'string' && meta.folder_handle_key) ||
    (folderName ? `folder:${folderName}` : convId);
  const metaTree = Array.isArray(meta.file_tree)
    ? (meta.file_tree as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  const files = metaTree.length > 0 ? metaTree : (convMeta?.fileTree || []);
  const fileCount =
    typeof meta.file_count === 'number' && meta.file_count > 0
      ? meta.file_count
      : (convMeta?.fileCount || files.length);
  return { folderName, folderKey, convId, files, fileCount };
}

export default function Projects() {
  const { user } = useAuth();
  const scope = useScope();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<ScopedProjectRecord[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ProjectFilter>('all');
  const [loading, setLoading] = useState(true);

  const [inspectProject, setInspectProject] = useState<ScopedProjectRecord | null>(null);
  const [inspectHandle, setInspectHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [inspectNeedPermission, setInspectNeedPermission] = useState(false);
  const [inspectFiles, setInspectFiles] = useState<string[]>([]);
  const [inspectFileHandles, setInspectFileHandles] = useState<Record<string, FileSystemFileHandle>>({});
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedFileContent, setSelectedFileContent] = useState<string>('');
  const [readingFile, setReadingFile] = useState(false);

  useEffect(() => {
    let active = true;
    const environment: 'personal' | 'joint' = scope.isJoint ? 'joint' : 'personal';
    const load = async () => {
      setLoading(true);
      const loaded = await loadScopedProjects({
        userId: user?.id,
        environment,
      });
      if (!active) return;
      setProjects(loaded);
      setLoading(false);
    };
    void load();
    const onVaultChanged = () => { void load(); };
    window.addEventListener('averia:vault-changed', onVaultChanged);
    return () => {
      active = false;
      window.removeEventListener('averia:vault-changed', onVaultChanged);
    };
  }, [user?.id, scope.isJoint, scope.workspaceId]);

  const visibleProjects = useMemo(() => projects.filter((project) => {
    const info = extractProjectFilesMeta(project);
    const matchesText = `${project.title || ''} ${project.content || ''} ${info.folderName || ''} ${info.files.join(' ')}`
      .toLowerCase()
      .includes(search.toLowerCase());
    const isPublished = Boolean(project.metadata?.published);
    const matchesFilter = filter === 'all' || (filter === 'published' ? isPublished : !isPublished);
    return matchesText && matchesFilter;
  }), [projects, search, filter]);

  const openProjectInspector = async (project: ScopedProjectRecord) => {
    const info = extractProjectFilesMeta(project);
    setInspectProject(project);
    setInspectHandle(null);
    setInspectNeedPermission(false);
    setInspectFiles(info.files);
    setInspectFileHandles({});
    setSelectedFilePath(null);
    setSelectedFileContent(project.content || '');

    if (info.folderKey) {
      const handle = await getStoredFolderHandle(info.folderKey);
      if (handle) {
        setInspectHandle(handle);
        try {
          const status = await (handle as any).queryPermission({ mode: 'readwrite' });
          if (status === 'granted') {
            const scanned = await listFolderDirectoryEntries(handle, 3);
            if (scanned.fileTree.length > 0) {
              setInspectFiles(scanned.fileTree);
              setInspectFileHandles(scanned.fileHandles);
            }
          } else {
            setInspectNeedPermission(true);
          }
        } catch {
          setInspectNeedPermission(true);
        }
      }
    }
  };

  const reconnectInspectorFolder = async () => {
    if (!inspectProject) return;
    let handle = inspectHandle;
    if (!handle) {
      if (!('showDirectoryPicker' in window)) {
        toast.error('File System Access API not supported in this browser.');
        return;
      }
      try {
        handle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
      } catch {
        return;
      }
    }
    if (!handle) return;
    try {
      const status = await (handle as any).requestPermission({ mode: 'readwrite' });
      if (status !== 'granted') {
        toast.error('Folder access permission denied.');
        return;
      }
      setInspectHandle(handle);
      setInspectNeedPermission(false);
      const info = extractProjectFilesMeta(inspectProject);
      await saveStoredFolderHandle(info.convId, handle);
      const scanned = await listFolderDirectoryEntries(handle, 3);
      setInspectFiles(scanned.fileTree);
      setInspectFileHandles(scanned.fileHandles);
      void persistScopedProject({
        userId: user?.id,
        environment: scope.isJoint ? 'joint' : 'personal',
        projectKey: (inspectProject.metadata?.project_id as string) || inspectProject.id,
        title: inspectProject.title || handle.name,
        content: inspectProject.content || `Local folder (${scanned.fileTree.length} entries)`,
        metadata: {
          ...(inspectProject.metadata || {}),
          local_folder: true,
          folder_name: handle.name,
          folder_handle_key: `folder:${handle.name}`,
          file_count: scanned.fileTree.length,
          file_tree: scanned.fileTree.slice(0, 60),
        },
      });
      toast.success(`Folder "${handle.name}" connected (${scanned.fileTree.length} entries)`);
    } catch {
      toast.error('Could not open folder.');
    }
  };

  const handleSelectInspectorFile = async (filePath: string) => {
    if (filePath.endsWith('/')) return;
    setSelectedFilePath(filePath);
    const fileHandle = inspectFileHandles[filePath];
    if (!fileHandle) {
      setSelectedFileContent(
        inspectNeedPermission
          ? 'Click "Grant Folder Access" above to read live file contents from disk.'
          : (inspectProject?.content || 'Preview unavailable without live folder connection.'),
      );
      return;
    }
    setReadingFile(true);
    try {
      const file = await fileHandle.getFile();
      if (file.size > 250000) {
        setSelectedFileContent(`File is ${(file.size / 1024).toFixed(1)} KB (too large for inline preview).`);
      } else {
        setSelectedFileContent(await file.text());
      }
    } catch {
      setSelectedFileContent('Unable to read file from local folder.');
    } finally {
      setReadingFile(false);
    }
  };

  return (
    <Layout showFooter={false}>
      <main className="min-h-screen px-4 pb-12 pt-16 md:px-8 md:pt-10 min-w-0 max-w-full overflow-x-hidden">
        <div className="mx-auto max-w-6xl min-w-0">
          <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="mb-2 text-sm text-muted-foreground">Averia AI</p>
              <h1 className="flex items-center gap-3 text-3xl font-semibold"><FolderOpen className="h-7 w-7 shrink-0" /> All Projects</h1>
            </div>
            <Button onClick={() => navigate('/averia-ai')} className="gap-2 shrink-0"><Plus className="h-4 w-4" /> New project</Button>
          </header>

          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search projects or folders" className="pl-10" />
            </div>
            <div className="flex flex-wrap gap-2" aria-label="Project filters">
              {(['all', 'recent', 'published'] as const).map((item) => (
                <Button key={item} variant={filter === item ? 'secondary' : 'ghost'} onClick={() => setFilter(item)} className="capitalize">{item === 'recent' ? 'In progress' : item}</Button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="py-16 text-center text-muted-foreground">Loading projects…</div>
          ) : visibleProjects.length === 0 ? (
            <div className="py-20 text-center">
              <FolderOpen className="mx-auto mb-4 h-10 w-10 text-muted-foreground" />
              <p className="text-lg font-medium">No matching projects</p>
              <p className="mt-1 text-sm text-muted-foreground">Projects and local folders you open in Averia AI will appear here.</p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {visibleProjects.map((project) => {
                const info = extractProjectFilesMeta(project);
                const previewFiles = info.files.filter((f) => !f.endsWith('/')).slice(0, 4);
                return (
                  <div
                    key={project.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate(`/averia-ai?project=${encodeURIComponent(project.id)}&resume=1`)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigate(`/averia-ai?project=${encodeURIComponent(project.id)}&resume=1`);
                      }
                    }}
                    className="group min-h-44 min-w-0 max-w-full break-words flex flex-col justify-between rounded-xl border border-border bg-card p-5 text-left transition-all duration-300 hover:-translate-y-0.5 hover:shadow-2xl cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="mb-3 flex items-start justify-between gap-2 min-w-0">
                        <FolderOpen className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5" />
                        <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0">
                          {info.folderName && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-zinc-900/70 px-2 py-0.5 text-[11px] font-mono text-zinc-200 max-w-[165px] truncate">
                              <FolderOpen className="h-3 w-3 shrink-0 text-zinc-400" />
                              <span className="truncate">{info.folderName}</span>
                            </span>
                          )}
                          {Boolean(project.metadata?.published) && (
                            <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] text-muted-foreground">Published</span>
                          )}
                        </div>
                      </div>
                      <h2 className="mb-1.5 text-lg font-semibold truncate">{project.title || 'Untitled Project'}</h2>
                      <p className="line-clamp-2 text-sm text-muted-foreground break-words">
                        {sanitizeProjectDescription(project.content)}
                      </p>

                      {(info.folderName || previewFiles.length > 0) && (
                        <div className="mt-3 rounded-lg border border-white/[0.06] bg-background/40 p-2.5 space-y-1.5 min-w-0">
                          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground font-mono">
                            <span className="truncate">
                              {info.folderName ? `Folder: ${info.folderName}` : 'Workspace Files'}
                            </span>
                            <span className="shrink-0">{info.fileCount} {info.fileCount === 1 ? 'file' : 'files'}</span>
                          </div>
                          {previewFiles.length > 0 && (
                            <div className="flex flex-wrap gap-1 min-w-0">
                              {previewFiles.map((file) => (
                                <span
                                  key={file}
                                  className="inline-flex items-center gap-1 rounded bg-white/[0.05] px-1.5 py-0.5 text-[10.5px] font-mono text-zinc-300 max-w-full truncate"
                                >
                                  <FileText className="h-2.5 w-2.5 shrink-0 text-zinc-400" />
                                  <span className="truncate">{file}</span>
                                </span>
                              ))}
                              {info.files.filter(f => !f.endsWith('/')).length > previewFiles.length && (
                                <span className="text-[10.5px] text-muted-foreground px-1">
                                  +{info.files.filter(f => !f.endsWith('/')).length - previewFiles.length} more
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="mt-4 pt-3 border-t border-border/60 flex items-center justify-between gap-2 min-w-0">
                      <time className="text-xs text-muted-foreground shrink-0" dateTime={project.created_at}>
                        {new Date(project.created_at).toLocaleDateString(undefined, { month: 'short', day: '2-digit', year: 'numeric' })}
                      </time>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs gap-1 text-muted-foreground hover:text-foreground"
                          onClick={(e) => {
                            e.stopPropagation();
                            void openProjectInspector(project);
                          }}
                        >
                          <FileCode className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Browse files</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="h-7 px-2.5 text-xs gap-1"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/averia-ai?project=${encodeURIComponent(project.id)}&resume=1`);
                          }}
                        >
                          <span>Open</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 text-muted-foreground/70 hover:text-destructive hover:bg-destructive/10"
                          title="Remove project"
                          aria-label="Remove project"
                          onClick={async (e) => {
                            e.stopPropagation();
                            const ok = await deleteScopedProject({
                              userId: user?.id,
                              environment: scope.isJoint ? 'joint' : 'personal',
                              projectId: project.id,
                            });
                            if (ok) {
                              setProjects(prev => prev.filter(p => p.id !== project.id));
                              toast.success('Project removed');
                            } else {
                              toast.error('Could not remove project');
                            }
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      <Dialog open={!!inspectProject} onOpenChange={(open) => !open && setInspectProject(null)}>
        <DialogContent className="max-w-3xl w-[94vw] max-h-[85vh] flex flex-col overflow-hidden">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2 text-base truncate">
              <FolderOpen className="h-4 w-4 text-zinc-400 shrink-0" />
              <span className="truncate">{inspectProject?.title || 'Project Files'}</span>
            </DialogTitle>
            <DialogDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                {inspectHandle
                  ? `Connected folder: ${inspectHandle.name} (${inspectFiles.length} entries)`
                  : inspectProject
                    ? `Folder: ${extractProjectFilesMeta(inspectProject).folderName || 'Virtual Workspace'} (${inspectFiles.length} indexed entries)`
                    : ''}
              </span>
              <div className="flex items-center gap-2">
                {(inspectNeedPermission || !inspectHandle) && (
                  <Button type="button" size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => void reconnectInspectorFolder()}>
                    <RefreshCw className="h-3 w-3" />
                    <span>{inspectHandle ? 'Grant Folder Access' : 'Attach Local Folder'}</span>
                  </Button>
                )}
                {inspectProject && (
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 text-xs gap-1"
                    onClick={() => navigate(`/averia-ai?project=${encodeURIComponent(inspectProject.id)}&resume=1`)}
                  >
                    <span>Open in Genesis</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </Button>
                )}
              </div>
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-5 gap-3 overflow-hidden pt-2">
            <div className="md:col-span-2 rounded-xl border border-border bg-secondary/20 p-2 overflow-y-auto max-h-56 md:max-h-none min-w-0">
              <div className="px-2 py-1 text-[10.5px] font-mono uppercase tracking-wider text-muted-foreground">
                Files ({inspectFiles.filter(f => !f.endsWith('/')).length})
              </div>
              {inspectFiles.length === 0 ? (
                <div className="px-2 py-4 text-xs text-muted-foreground">
                  No indexed files yet. Attach or open this folder in Genesis to sync files.
                </div>
              ) : (
                <div className="space-y-0.5">
                  {inspectFiles.map((entry) => {
                    const isDir = entry.endsWith('/');
                    const active = selectedFilePath === entry;
                    return (
                      <button
                        key={entry}
                        type="button"
                        disabled={isDir}
                        onClick={() => void handleSelectInspectorFile(entry)}
                        className={`w-full flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs font-mono transition-colors min-w-0 ${
                          isDir
                            ? 'text-muted-foreground/80 cursor-default'
                            : active
                              ? 'bg-primary/15 text-primary font-medium'
                              : 'hover:bg-white/[0.06] text-foreground/85'
                        }`}
                      >
                        {isDir ? (
                          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        )}
                        <span className="truncate flex-1 min-w-0">{entry}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="md:col-span-3 rounded-xl border border-border bg-background/60 flex flex-col overflow-hidden min-w-0 min-h-[180px]">
              <div className="px-3 py-2 border-b border-border/60 text-xs font-mono text-muted-foreground truncate shrink-0">
                {selectedFilePath || 'Select a file to inspect contents'}
              </div>
              <pre className="flex-1 overflow-auto p-3 text-[11.5px] font-mono text-foreground/90 whitespace-pre-wrap break-words">
                {readingFile ? 'Reading file…' : (selectedFileContent || 'No preview content.')}
              </pre>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Layout>
  );
}
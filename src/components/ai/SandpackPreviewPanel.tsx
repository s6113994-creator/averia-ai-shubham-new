import React, { Component, useEffect, useMemo, useState } from 'react';
import {
  SandpackCodeEditor,
  SandpackFileExplorer,
  SandpackLayout,
  SandpackPreview,
  SandpackProvider,
  useSandpack,
} from '@codesandbox/sandpack-react';
import { AlertTriangle, Code, Eye, RotateCcw, Sparkles } from 'lucide-react';
import type { GenesisProjectFile } from '@/lib/genesisOrchestrator';

export interface SandpackPreviewPanelProps {
  files: GenesisProjectFile[];
  initialView?: 'preview' | 'code';
  /** Controlled view mode from parent unified header; when provided, internal duplicate header is hidden. */
  controlledView?: 'preview' | 'code';
  onFixWithAegis?: (errorTrace: string) => void;
}

const NEXTJS_EXCLUDED_RE =
  /(^|\/)(_app|_document)\.(tsx|jsx|ts|js)$|(^|\/)next\.config\.|prisma\/schema\.prisma$/i;

export const CURATED_SANDPACK_DEPS: Record<string, string> = {
  'react-icons': '^5.3.0',
  'lucide-react': '^0.460.0',
  'framer-motion': '^11.0.0',
  'recharts': '^2.12.0',
  'clsx': '^2.1.1',
  'tailwind-merge': '^2.5.0',
  'date-fns': '^3.6.0',
  'zod': '^3.23.0',
  'zustand': '^4.5.0',
  'axios': '^1.7.0',
};

/**
 * Resolves a bare npm import specifier to its root package name:
 * e.g. `react-icons/fa` -> `react-icons`, `@radix-ui/react-dialog/dist` -> `@radix-ui/react-dialog`.
 */
export function extractRootPackageName(specifier: string): string | null {
  const s = (specifier || '').trim();
  if (!s || s.startsWith('./') || s.startsWith('../') || s.startsWith('@/') || s.startsWith('/') || s.startsWith('node:') || /^(https?:|blob:|data:)/i.test(s)) {
    return null;
  }
  const parts = s.split('/');
  const root = s.startsWith('@')
    ? (parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null)
    : parts[0];
  if (!root || root === 'react' || root === 'react-dom' || root === 'typescript') {
    return null;
  }
  return root;
}

/**
 * Scans every `.ts/.tsx/.js/.jsx` file in the Sandpack virtual filesystem for bare package
 * imports and maps them to curated versions (fallback `'latest'`).
 */
export function resolveSandpackDependencies(
  files: Record<string, string>,
  extraPackages: string[] = []
): Record<string, string> {
  const deps: Record<string, string> = {
    'lucide-react': CURATED_SANDPACK_DEPS['lucide-react'],
  };

  const addPkg = (rawSpec: string) => {
    const root = extractRootPackageName(rawSpec);
    if (!root) return;
    if (!deps[root]) {
      deps[root] = CURATED_SANDPACK_DEPS[root] || 'latest';
    }
  };

  for (const [path, code] of Object.entries(files || {})) {
    if (!/\.(ts|tsx|js|jsx)$/i.test(path) || typeof code !== 'string') continue;
    // Match `import ... from 'pkg'`, `export ... from 'pkg'`, and side-effect `import 'pkg'`
    const fromRe = /(?:from\s+|import\s+)(['"])([^'"]+)\1/g;
    let m: RegExpExecArray | null;
    while ((m = fromRe.exec(code)) !== null) {
      addPkg(m[2]);
    }
  }

  for (const extra of extraPackages) {
    addPkg(extra);
  }

  return deps;
}

/**
 * Parses a missing package name from Sandpack `DependencyNotFoundError` messages.
 */
export function parseMissingDependencyFromError(errMsg: string): string | null {
  if (!errMsg) return null;
  const patterns = [
    /Could not find dependency:\s*['"]([^'"]+)['"]/i,
    /DependencyNotFoundError[^'"]*['"]([^'"]+)['"]/i,
    /Cannot find module\s*['"]([^'"]+)['"]/i,
  ];
  for (const re of patterns) {
    const m = errMsg.match(re);
    if (m?.[1]) {
      return extractRootPackageName(m[1]);
    }
  }
  return null;
}

function containsJsxSyntax(code: string): boolean {
  return /className\s*=|return\s*\(\s*<|<[A-Z][A-Za-z0-9]*[\s/>]|<(?:div|span|main|section|header|footer|nav|button|input|form|h[1-6]|p|ul|li|a|img|svg)\b[\s>]/.test(
    code
  );
}

function normalizePosix(p: string): string {
  const parts: string[] = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length > 0) parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return `/${parts.join('/')}`;
}

function computeRelSpecifier(fromFile: string, toFile: string): string {
  const fromParts = fromFile.replace(/^\/+/, '').split('/').slice(0, -1);
  const toParts = toFile.replace(/^\/+/, '').replace(/\.(tsx|jsx|ts|js)$/i, '').split('/');
  let i = 0;
  while (i < fromParts.length && i < toParts.length && fromParts[i] === toParts[i]) i++;
  const ups = '../'.repeat(fromParts.length - i);
  const rel = ups + toParts.slice(i).join('/');
  return rel.startsWith('.') ? rel : `./${rel}`;
}

/**
 * Deterministic relative import-path fixer:
 * Resolves broken relative imports (e.g. `./gameTypes` inside `/utils/gameUtils.ts`,
 * or `../../GameProvider` inside `/components/Board/Snake.tsx`) against the actual
 * Sandpack file map by basename match and rewrites them to the exact valid relative path.
 */
function fixRelativeImportsInMap(mapped: Record<string, string>): void {
  const allPaths = Object.keys(mapped).filter(p => /\.(tsx|jsx|ts|js)$/i.test(p));
  const pathSetLower = new Set(allPaths.map(p => p.toLowerCase()));
  const byBaseName = new Map<string, string[]>();

  for (const p of allPaths) {
    const fileName = p.split('/').pop() || '';
    const base = fileName.replace(/\.(tsx|jsx|ts|js)$/i, '').toLowerCase();
    if (!base) continue;
    if (!byBaseName.has(base)) byBaseName.set(base, []);
    byBaseName.get(base)!.push(p);
  }

  for (const fromPath of allPaths) {
    const dir = fromPath.slice(0, fromPath.lastIndexOf('/')) || '/';
    mapped[fromPath] = mapped[fromPath].replace(
      /(from\s*['"]|import\s*['"])(\.\.?\/[^'"]+)(['"])/g,
      (full, prefix: string, spec: string, quote: string) => {
        const cleanSpec = spec.replace(/\.(tsx|jsx|ts|js)$/i, '');
        const resolved = normalizePosix(`${dir}/${cleanSpec}`).toLowerCase();
        const exactCandidates = [
          resolved,
          `${resolved}.tsx`,
          `${resolved}.ts`,
          `${resolved}.jsx`,
          `${resolved}.js`,
          `${resolved}/index.tsx`,
          `${resolved}/index.ts`,
        ];
        if (exactCandidates.some(c => pathSetLower.has(c))) {
          return full;
        }
        const targetBase = (cleanSpec.split('/').pop() || '').toLowerCase();
        const matches = byBaseName.get(targetBase);
        if (matches && matches.length > 0) {
          const rewritten = computeRelSpecifier(fromPath, matches[0]);
          return `${prefix}${rewritten}${quote}`;
        }
        return full;
      }
    );
  }
}

/**
 * Converts a project's VFS files into Sandpack's virtual filesystem format (`/{path}`).
 * Auto-upgrades any `.ts` file containing JSX syntax to `.tsx` and deterministically
 * resolves broken relative imports against the actual generated file map.
 * Always provides a valid `/App.tsx` entry point and `/index.tsx` mount file.
 */
export function mapFilesToSandpack(files: GenesisProjectFile[]): Record<string, string> {
  const mapped: Record<string, string> = {};
  const renamedFromTs = new Map<string, string>();

  for (const f of files || []) {
    if (!f?.path || typeof f.content !== 'string') continue;
    const clean = f.path.trim().replace(/^\/+/, '').replace(/^\.\//, '');
    if (!clean || NEXTJS_EXCLUDED_RE.test(clean)) continue;
    // Strip leading src/ so imports like `./components/...` match Sandpack's react-ts root
    let spPath = clean.startsWith('src/') ? `/${clean.slice(4)}` : `/${clean}`;
    if (spPath === '/index.html') continue;

    // Auto-fix .ts files containing JSX syntax -> .tsx
    if (/\.ts$/i.test(spPath) && !/\.d\.ts$/i.test(spPath) && containsJsxSyntax(f.content)) {
      const baseName = spPath.replace(/\.ts$/i, '');
      spPath = `${baseName}.tsx`;
      renamedFromTs.set(`${baseName}.ts`, `${baseName}.tsx`);
    }

    mapped[spPath] = f.content;
  }

  // Update explicit `.ts` relative import specifiers if any were auto-renamed to `.tsx`
  if (renamedFromTs.size > 0) {
    for (const [path, code] of Object.entries(mapped)) {
      mapped[path] = code.replace(/(from\s*['"]|import\s*['"])([^'"]+\.ts)(['"])/g, (_m, p1, spec, p3) => {
        return `${p1}${spec.replace(/\.ts$/i, '.tsx')}${p3}`;
      });
    }
  }

  // Deterministically rewrite broken relative imports against the actual file map
  fixRelativeImportsInMap(mapped);

  if (!mapped['/App.tsx']) {
    if (mapped['/App.jsx']) {
      mapped['/App.tsx'] = mapped['/App.jsx'];
    } else if (mapped['/pages/HomePage.tsx']) {
      mapped['/App.tsx'] = `import HomePage from './pages/HomePage';\nexport default function App() { return <HomePage />; }\n`;
    } else {
      mapped['/App.tsx'] = `export default function App() { return <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-8 text-sm">Ready to build. Ask Aegis-14B or Genesis to generate your app.</div>; }\n`;
    }
  }

  if (!mapped['/index.tsx']) {
    mapped['/index.tsx'] = [
      `import React, { StrictMode } from 'react';`,
      `import { createRoot } from 'react-dom/client';`,
      `import App from './App';`,
      `const rootEl = document.getElementById('root') || document.body.firstElementChild;`,
      `if (rootEl) createRoot(rootEl).render(<StrictMode><App /></StrictMode>);`,
    ].join('\n');
  }

  if (!mapped['/public/index.html']) {
    mapped['/public/index.html'] = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Averia Studio Preview</title><script src="https://cdn.tailwindcss.com"></script></head><body class="bg-zinc-950 text-zinc-100"><div id="root"></div></body></html>`;
  }

  return mapped;
}

class SandpackErrorBoundary extends Component<
  {
    children: React.ReactNode;
    onError: (errMsg: string) => void;
    fallback: (errMsg: string, reset: () => void) => React.ReactNode;
  },
  { hasError: boolean; message: string }
> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || String(error) };
  }

  componentDidCatch(error: Error) {
    this.props.onError(error?.message || String(error));
  }

  reset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return this.props.fallback(this.state.message, this.reset);
    }
    return this.props.children;
  }
}

const SandpackErrorWatcher: React.FC<{ onRuntimeError: (msg: string) => void }> = ({
  onRuntimeError,
}) => {
  const { sandpack } = useSandpack();

  useEffect(() => {
    if (sandpack.error?.message) {
      onRuntimeError(sandpack.error.message);
    }
  }, [sandpack.error, onRuntimeError]);

  return null;
};

export const SandpackPreviewPanel: React.FC<SandpackPreviewPanelProps> = ({
  files,
  initialView = 'preview',
  controlledView,
  onFixWithAegis,
}) => {
  const [internalView, setInternalView] = useState<'preview' | 'code'>(initialView);
  const view = controlledView ?? internalView;
  const setView = setInternalView;
  const [reloadKey, setReloadKey] = useState(0);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [autoRetriedTimeout, setAutoRetriedTimeout] = useState(false);
  const [extraDeps, setExtraDeps] = useState<string[]>([]);
  const [autoRetriedDeps, setAutoRetriedDeps] = useState<Record<string, boolean>>({});

  // Stable content signature prevents duplicate Sandpack remounts/canceled preflights during unrelated streaming renders
  const filesSignature = useMemo(() => {
    return (files || [])
      .map(f => `${f.path}:${f.content?.length || 0}:${(f.content || '').slice(0, 24)}:${(f.content || '').slice(-24)}`)
      .sort()
      .join('|');
  }, [files]);

  const sandpackFiles = useMemo(() => mapFilesToSandpack(files), [filesSignature]); // eslint-disable-line react-hooks/exhaustive-deps
  const resolvedDeps = useMemo(
    () => resolveSandpackDependencies(sandpackFiles, extraDeps),
    [sandpackFiles, extraDeps]
  );

  useEffect(() => {
    setRuntimeError(null);
    setAutoRetriedTimeout(false);
    setAutoRetriedDeps({});
  }, [filesSignature]);

  // Auto-add missing dependency once when Sandpack reports DependencyNotFoundError
  useEffect(() => {
    if (!runtimeError) return;
    const missingPkg = parseMissingDependencyFromError(runtimeError);
    if (missingPkg && !autoRetriedDeps[missingPkg]) {
      setAutoRetriedDeps(prev => ({ ...prev, [missingPkg]: true }));
      setExtraDeps(prev => (prev.includes(missingPkg) ? prev : [...prev, missingPkg]));
      setRuntimeError(null);
      setReloadKey(k => k + 1);
    }
  }, [runtimeError, autoRetriedDeps]);

  // Auto-retry once gracefully when Sandpack reports `TIME_OUT`
  useEffect(() => {
    if (runtimeError && /TIME_OUT/i.test(runtimeError) && !autoRetriedTimeout) {
      setAutoRetriedTimeout(true);
      const t = setTimeout(() => {
        setRuntimeError(null);
        setReloadKey(k => k + 1);
      }, 600);
      return () => clearTimeout(t);
    }
  }, [runtimeError, autoRetriedTimeout]);

  // Listen for runtime error events from the iframe window
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'AVERIA_RUNTIME_ERROR' && e.data?.error?.message) {
        setRuntimeError(String(e.data.error.message));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const renderCrashFallback = (errMsg: string, reset?: () => void) => (
    <div className="w-full h-full bg-[#090a0d] text-zinc-100 flex items-center justify-center p-6">
      <div className="max-w-lg w-full rounded-2xl border border-rose-500/35 bg-rose-950/20 p-5 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-white">
              Preview crashed — view error or switch to Code
            </h3>
            <pre className="mt-2 text-[11px] font-mono text-rose-200/90 bg-black/40 border border-white/10 rounded-lg p-3 overflow-x-auto max-h-40 whitespace-pre-wrap">
              {errMsg}
            </pre>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onFixWithAegis && (
            <button
              type="button"
              onClick={() => onFixWithAegis(errMsg)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-medium transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Fix with Aegis-14B
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              reset?.();
              setRuntimeError(null);
              setView('code');
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-medium transition-colors"
          >
            <Code className="h-3.5 w-3.5" />
            Switch to Code
          </button>
          <button
            type="button"
            onClick={() => {
              reset?.();
              setRuntimeError(null);
              setReloadKey(k => k + 1);
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/10 text-zinc-200 text-xs font-medium transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Retry Preview
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="w-full h-full min-h-0 flex-1 flex flex-col bg-[#0b0d11] overflow-hidden">
      {/* Only show internal toolbar when not controlled by the unified outer top bar */}
      {!controlledView && (
        <div className="shrink-0 h-10 px-3 border-b border-white/10 bg-[#111318] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-compact-pill
              onClick={() => setView('preview')}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-xs font-medium transition-colors ${
                view === 'preview'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              Preview
            </button>
            <button
              type="button"
              data-compact-pill
              onClick={() => setView('code')}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-xs font-medium transition-colors ${
                view === 'code'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Code className="h-3.5 w-3.5" />
              Code
            </button>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono text-zinc-500 hidden sm:inline">
              Sandpack Bundler • {Object.keys(sandpackFiles).length} files
            </span>
            <button
              type="button"
              data-compact-pill
              onClick={() => {
                setRuntimeError(null);
                setReloadKey(k => k + 1);
              }}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-xs font-medium transition-colors"
              title="Reset / Reload Preview"
            >
              <RotateCcw className="h-3 w-3" />
              Reload
            </button>
          </div>
        </div>
      )}

      {/* Main Sandpack Area wrapped in strict ErrorBoundary */}
      <div className="flex-1 h-full min-h-0 flex flex-col overflow-hidden">
        {runtimeError && view === 'preview' ? (
          renderCrashFallback(runtimeError)
        ) : (
          <SandpackErrorBoundary
            key={reloadKey}
            onError={msg => setRuntimeError(msg)}
            fallback={(msg, reset) => renderCrashFallback(msg, reset)}
          >
            <SandpackProvider
              template="react-ts"
              theme="dark"
              files={sandpackFiles}
              customSetup={{
                dependencies: resolvedDeps,
              }}
              options={{
                externalResources: ['https://cdn.tailwindcss.com'],
                recompileMode: 'delayed',
                recompileDelay: 400,
              }}
            >
              <SandpackErrorWatcher onRuntimeError={msg => setRuntimeError(msg)} />
              <SandpackLayout
                style={{
                  height: '100%',
                  minHeight: '100%',
                  width: '100%',
                  flex: 1,
                  border: 'none',
                  borderRadius: 0,
                  background: '#0b0d11',
                }}
              >
                {view === 'code' ? (
                  <>
                    <SandpackFileExplorer style={{ height: '100%', minWidth: 160, maxWidth: 220 }} />
                    <SandpackCodeEditor
                      showTabs
                      showLineNumbers
                      showInlineErrors
                      style={{ height: '100%', flex: 1 }}
                    />
                  </>
                ) : (
                  <SandpackPreview
                    showOpenInCodeSandbox={false}
                    showRefreshButton={false}
                    style={{ height: '100%', minHeight: '100%', width: '100%', flex: 1 }}
                  />
                )}
              </SandpackLayout>
            </SandpackProvider>
          </SandpackErrorBoundary>
        )}
      </div>
    </div>
  );
};

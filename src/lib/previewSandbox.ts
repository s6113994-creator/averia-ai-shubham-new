import {
  buildPromptDrivenFallbackPlan,
  type GenesisDynamicPlan,
  type UserSupabaseConfig,
} from '@/lib/genesisPlanner';
import { ensureCanonicalFileExtension } from '@/lib/genesisDirectEngine';
import type { GenesisProjectFile } from '@/lib/genesisOrchestrator';

export interface PreviewSandboxOptions {
  files: GenesisProjectFile[];
  plan?: GenesisDynamicPlan | null;
  supabaseConfig?: UserSupabaseConfig | null;
  brandTitle?: string;
}

const RUNTIME_EXCLUSIONS = [
  /^server\//i,
  /^api\//i,
  /vite\.config\./i,
  /tailwind\.config\./i,
  /drizzle\.config\./i,
  /next\.config\./i,
  /prisma\/schema\.prisma$/i,
  /(^|\/)_app\.(tsx|jsx|ts|js)$/i,
  /(^|\/)_document\.(tsx|jsx|ts|js)$/i,
  /\.d\.ts$/i,
  /src\/db\/schema/i,
];

function inferLanguage(path: string, fenceLang = ''): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.tsx')) return 'tsx';
  if (lower.endsWith('.ts')) return 'ts';
  if (lower.endsWith('.jsx')) return 'jsx';
  if (lower.endsWith('.js')) return 'js';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.html')) return 'html';
  if (lower.endsWith('.json')) return 'json';
  return fenceLang || 'tsx';
}

export function isRunnableClientModule(path: string): boolean {
  const clean = ensureCanonicalFileExtension(path);
  if (!/\.(ts|tsx|js|jsx|css|html|json)$/i.test(clean)) return false;
  return !RUNTIME_EXCLUSIONS.some(re => re.test(clean));
}

/**
 * Robust multi-file parser for fenced code blocks returned by Aegis-14B / Genesis.
 * Supports:
 *   - ```tsx src/App.tsx
 *   - ```tsx path="src/App.tsx"  /  path=src/App.tsx  /  file=src/App.tsx
 *   - ```tsx\n// src/App.tsx\n...
 *   - ===FILE: src/App.tsx=== ... ===END===
 */
export function parseMultiFileCodeBlocks(rawText: string): GenesisProjectFile[] {
  if (!rawText) return [];

  const fileMap = new Map<string, GenesisProjectFile>();
  const register = (rawPath: string, content: string, fenceLang = '') => {
    const cleanPath = ensureCanonicalFileExtension(
      rawPath
        .trim()
        .replace(/^['"`]+|['"`]+$/g, '')
        .replace(/^\.\//, '')
        .replace(/^\/+/, ''),
      content
    );
    if (!cleanPath || cleanPath.includes('..') || !isRunnableClientModule(cleanPath)) return;

    // Strip stray leading/trailing markdown fences and accidental bare filename header on line 1
    let cleanedContent = (content || '')
      .replace(/^\s*```(?:tsx|jsx|ts|js|css|html|json)?[^\n]*\r?\n?/i, '')
      .replace(/\r?\n?```\s*$/i, '')
      .trim();

    const lines = cleanedContent.split(/\r?\n/);
    const firstLine = (lines[0] || '').trim();
    const baseName = cleanPath.split('/').pop() || cleanPath;
    if (
      firstLine &&
      (
        firstLine.toLowerCase() === cleanPath.toLowerCase() ||
        firstLine.toLowerCase() === baseName.toLowerCase() ||
        firstLine.replace(/^#+\s*/, '').replace(/^file:\s*/i, '').trim().toLowerCase() === cleanPath.toLowerCase() ||
        /^`?[\w./-]+\.(tsx|jsx|ts|js|css|html|json)`?:?$/i.test(firstLine)
      )
    ) {
      lines.shift();
      cleanedContent = lines.join('\n').trim();
    }

    if (!cleanedContent) return;
    fileMap.set(cleanPath.toLowerCase(), {
      path: cleanPath,
      content: cleanedContent,
      language: inferLanguage(cleanPath, fenceLang),
    });
  };

  // Format 1: ===FILE: path=== blocks
  const markerRe = /===FILE:\s*([^\n=]+?)===\s*\n([\s\S]*?)(?====END===|===FILE:|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = markerRe.exec(rawText)) !== null) {
    register(m[1], m[2]);
  }

  // Format 2: Markdown fenced code blocks with file path in info string or first-line comment
  const fenceRe = /```([a-zA-Z0-9_-]*)([^\n]*)\n([\s\S]*?)```/g;
  while ((m = fenceRe.exec(rawText)) !== null) {
    const lang = (m[1] || '').toLowerCase();
    const infoRest = (m[2] || '').trim();
    const body = m[3] || '';
    let pathCandidate = '';

    const attrMatch = infoRest.match(/(?:path|file|filename)\s*=\s*["']?([^"'\s]+)["']?/i);
    if (attrMatch?.[1]) {
      pathCandidate = attrMatch[1];
    } else if (/^[\w./-]+\.(tsx|jsx|ts|js|css|html|json)$/i.test(infoRest)) {
      pathCandidate = infoRest;
    } else {
      const firstLine = body.split('\n')[0]?.trim() || '';
      const commentPath = firstLine.match(/^(?:\/\/|\/\*|<!--)\s*(?:file:\s*)?([\w./-]+\.(tsx|jsx|ts|js|css|html|json))/i);
      if (commentPath?.[1]) {
        pathCandidate = commentPath[1];
      }
    }

    if (pathCandidate) {
      register(pathCandidate, body, lang);
    }
  }

  // Fallback: single JSX/TSX block with no explicit filename -> src/App.tsx
  if (fileMap.size === 0) {
    const single = rawText.match(/```(?:tsx|jsx|ts|js)[^\n]*\n([\s\S]*?)```/i);
    if (single?.[1] && /export\s+default\b|<[A-Z][A-Za-z0-9]*[\s/>]/.test(single[1])) {
      register('src/App.tsx', single[1], 'tsx');
    }
  }

  return Array.from(fileMap.values());
}

/**
 * Legacy-compatible helper retained for non-Sandpack callers.
 * Live preview execution now runs inside `@codesandbox/sandpack-react`
 * via `SandpackPreviewPanel` (manual Babel + Blob URL + Regex `rewriteSpecifiers()` removed).
 */
export function buildPreviewSandboxHtml(options: PreviewSandboxOptions): string {
  const { files, brandTitle } = options;
  const plan = options.plan || buildPromptDrivenFallbackPlan({
    userPrompt: brandTitle || 'Averia Application',
    workspaceFileTree: (files || []).map(f => f.path),
  });
  const htmlFile = (files || []).find(f => /^(?:public\/|src\/)?index\.html$/i.test(f.path));
  if (htmlFile?.content?.trim()) {
    return htmlFile.content;
  }
  return `<!DOCTYPE html>
<html lang="en" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${plan.appTitle}</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-zinc-950 text-zinc-100 min-h-screen flex items-center justify-center p-6 font-sans">
  <div id="root" class="text-center space-y-2">
    <h1 class="text-lg font-semibold text-white">${plan.appTitle}</h1>
    <p class="text-xs text-zinc-400">Bundled live inside Sandpack (${(files || []).length} file(s)).</p>
  </div>
</body>
</html>`;
}

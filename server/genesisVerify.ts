import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import ts from 'typescript';
import * as esbuild from 'esbuild';

export interface VerifyProjectFileInput {
  path: string;
  content: string;
  language?: string;
}

export interface VerifyManifestRoute {
  route: string;
  label: string;
  componentName: string;
  filePath: string;
}

export interface VerifyManifestInput {
  appTitle?: string;
  mountId?: string;
  routes?: VerifyManifestRoute[];
}

export interface GenesisVerifyIssue {
  file: string;
  line: number;
  message: string;
  rule: string;
}

export interface GenesisVerifyResult {
  ok: boolean;
  errors: GenesisVerifyIssue[];
  checksRun: string[];
  workspaceId: string;
}

const KNOWN_EXTENSIONLESS_MAP: Record<string, string> = {
  router: 'src/router.tsx',
  'src/router': 'src/router.tsx',
  apppages: 'src/pages/AppPages.tsx',
  'src/pages/apppages': 'src/pages/AppPages.tsx',
  homepage: 'src/pages/HomePage.tsx',
  'src/pages/homepage': 'src/pages/HomePage.tsx',
  datasdk: 'src/lib/dataSdk.ts',
  'src/lib/datasdk': 'src/lib/dataSdk.ts',
  engine: 'src/lib/engine.ts',
  'src/lib/engine': 'src/lib/engine.ts',
  qaguard: 'src/lib/qaGuard.ts',
  'src/lib/qaguard': 'src/lib/qaGuard.ts',
  ui: 'src/components/ui.tsx',
  'src/components/ui': 'src/components/ui.tsx',
  styles: 'src/styles.css',
  'src/styles': 'src/styles.css',
  schema: 'schema.sql',
  manifest: 'manifest.json',
  package: 'package.json',
  readme: 'README.md',
  'server/index': 'server/index.ts',
};

function normalizeRelPath(rawPath: string): string {
  const cleaned = (rawPath || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^[./]+/, '')
    .replace(/^['"`]|['"`]$/g, '');
  const lower = cleaned.toLowerCase();
  if (KNOWN_EXTENSIONLESS_MAP[lower]) {
    return KNOWN_EXTENSIONLESS_MAP[lower];
  }
  return cleaned;
}

function findDuplicateTopLevelDeclarations(content: string): Array<{ name: string; line: number }> {
  const duplicates: Array<{ name: string; line: number }> = [];
  const declared = new Set<string>();
  let exportDefaultCount = 0;
  let depth = 0;
  const lines = content.split('\n');

  for (let idx = 0; idx < lines.length; idx++) {
    const trimmed = lines[idx].trim();
    if (depth === 0 && trimmed && !trimmed.startsWith('//') && !trimmed.startsWith('/*') && !trimmed.startsWith('*')) {
      if (/^export\s+default\b/.test(trimmed)) {
        exportDefaultCount++;
        if (exportDefaultCount > 1) {
          duplicates.push({ name: 'export default', line: idx + 1 });
        }
      }
      const match = trimmed.match(/^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/);
      if (match) {
        const name = match[1];
        if (declared.has(name)) {
          duplicates.push({ name, line: idx + 1 });
        } else {
          declared.add(name);
        }
      }
    }
    const stripped = trimmed.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '');
    for (const ch of stripped) {
      if (ch === '{') depth++;
      else if (ch === '}') depth = Math.max(0, depth - 1);
    }
  }
  return duplicates;
}

/**
 * Writes generated Genesis project files into an isolated temporary workspace
 * (`/tmp/genesis-verify-<uuid>` or OS temp dir), executes real TypeScript/esbuild
 * syntax checks and cross-file route/mount validation, and deletes the workspace.
 */
export async function verifyGenesisProjectFiles(
  files: VerifyProjectFileInput[],
  manifest?: VerifyManifestInput
): Promise<GenesisVerifyResult> {
  const workspaceId = crypto.randomUUID();
  const tempRoot = path.join(os.tmpdir(), `genesis-verify-${workspaceId}`);
  const errors: GenesisVerifyIssue[] = [];
  const checksRun: string[] = ['temp-sandbox-write', 'extension-check', 'duplicate-declaration-audit', 'cross-file-route-audit'];

  fs.mkdirSync(tempRoot, { recursive: true });

  try {
    const writtenFiles: Array<{ relPath: string; absPath: string; content: string }> = [];

    // 1. Write all project files safely inside the isolated temp workspace
    for (const file of files || []) {
      const relPath = normalizeRelPath(file.path);
      if (!relPath) continue;

      const absPath = path.resolve(tempRoot, relPath);
      if (!absPath.startsWith(tempRoot + path.sep) && absPath !== tempRoot) {
        errors.push({
          file: relPath,
          line: 1,
          message: `Path traversal blocked for "${relPath}".`,
          rule: 'sandbox-path-safety',
        });
        continue;
      }

      if (!/\.[a-zA-Z0-9]{1,8}$/.test(relPath) && !/^Dockerfile$/i.test(relPath)) {
        errors.push({
          file: relPath,
          line: 1,
          message: `File "${relPath}" is missing an explicit file extension.`,
          rule: 'missing-extension',
        });
      }

      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      const content = typeof file.content === 'string' ? file.content : '';
      fs.writeFileSync(absPath, content, 'utf8');
      writtenFiles.push({ relPath, absPath, content });
    }

    // 2. Re-read from disk & run real parser/compiler checks per file
    const tsFilePaths: string[] = [];

    for (const entry of writtenFiles) {
      const diskContent = fs.readFileSync(entry.absPath, 'utf8');
      const lower = entry.relPath.toLowerCase();

      if (diskContent.trim().length < 25) {
        errors.push({
          file: entry.relPath,
          line: 1,
          message: `File "${entry.relPath}" is empty or truncated (${diskContent.trim().length} chars).`,
          rule: 'empty-or-truncated',
        });
        continue;
      }

      if (lower.endsWith('.json')) {
        try {
          JSON.parse(diskContent);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push({
            file: entry.relPath,
            line: 1,
            message: `Invalid JSON: ${msg}`,
            rule: 'json-parse',
          });
        }
        continue;
      }

      if (lower.endsWith('.html')) {
        if (!/<\/html>/i.test(diskContent) && !/<\/body>/i.test(diskContent)) {
          errors.push({
            file: entry.relPath,
            line: diskContent.split('\n').length,
            message: 'HTML file missing closing </body> or </html> tag (truncated).',
            rule: 'html-truncated',
          });
        }
        if (!diskContent.includes('id="app"') && !diskContent.includes("id='app'") && !diskContent.includes('id="root"')) {
          errors.push({
            file: entry.relPath,
            line: 1,
            message: 'index.html is missing #app mount element.',
            rule: 'missing-mount-point',
          });
        }
        const plainScripts = diskContent.matchAll(/<script(?![^>]*(?:type=["']text\/babel["']|src=))[^>]*>([\s\S]*?)<\/script>/gi);
        for (const m of plainScripts) {
          const body = m[1] || '';
          if (/\(\s*[a-zA-Z_$][a-zA-Z0-9_$]*\s*:\s*(?:string|number|boolean|any|Record<|React\.)/m.test(body)) {
            errors.push({
              file: entry.relPath,
              line: 1,
              message: 'Plain <script> tag without type="text/babel" contains raw TypeScript type annotations.',
              rule: 'ts-in-plain-script',
            });
          }
        }
        continue;
      }

      if (/\.(ts|tsx|js|jsx)$/i.test(lower) && !lower.endsWith('.d.ts')) {
        tsFilePaths.push(entry.absPath);

        // Duplicate top-level declaration check
        const dups = findDuplicateTopLevelDeclarations(diskContent);
        for (const d of dups) {
          errors.push({
            file: entry.relPath,
            line: d.line,
            message: `Duplicate top-level declaration "${d.name}".`,
            rule: 'duplicate-declaration',
          });
        }

        // Legacy ReactDOM.render check
        if (/\bReactDOM\.render\s*\(/.test(diskContent)) {
          errors.push({
            file: entry.relPath,
            line: 1,
            message: 'Legacy ReactDOM.render() detected; use React 18 createRoot() on #app.',
            rule: 'legacy-reactdom-render',
          });
        }

        // JSX class= attribute check
        if (/\.(tsx|jsx)$/i.test(lower) && /<[a-zA-Z][a-zA-Z0-9]*\b[^>]*\sclass=["'][^"']*["']/.test(diskContent)) {
          errors.push({
            file: entry.relPath,
            line: 1,
            message: 'Invalid JSX attribute "class=" found; use "className=".',
            rule: 'jsx-class-attribute',
          });
        }

        // Mid-line trailing truncation check
        const lastLine = (diskContent.trim().split('\n').pop() || '').trim();
        if (/(?:\.|=>|[=+\-*,:([]|&&|\|\|)$/.test(lastLine) && !lastLine.endsWith('++') && !lastLine.endsWith('--')) {
          errors.push({
            file: entry.relPath,
            line: diskContent.split('\n').length,
            message: `File appears truncated mid-statement: "${lastLine.slice(-40)}".`,
            rule: 'mid-line-truncation',
          });
        }

        // Real esbuild JSX/TS transform syntax check
        const loader = lower.endsWith('.tsx')
          ? 'tsx'
          : lower.endsWith('.ts')
            ? 'ts'
            : lower.endsWith('.jsx')
              ? 'jsx'
              : 'js';
        try {
          await esbuild.transform(diskContent, {
            loader,
            jsx: 'transform',
            sourcefile: entry.relPath,
          });
        } catch (esErr: unknown) {
          const failure = esErr as { errors?: Array<{ text?: string; location?: { line?: number } }>; message?: string };
          if (Array.isArray(failure.errors) && failure.errors.length > 0) {
            for (const e of failure.errors) {
              errors.push({
                file: entry.relPath,
                line: e.location?.line || 1,
                message: e.text || 'Syntax error during esbuild transform',
                rule: 'esbuild-syntax',
              });
            }
          } else {
            errors.push({
              file: entry.relPath,
              line: 1,
              message: failure.message || String(esErr),
              rule: 'esbuild-syntax',
            });
          }
        }
      }
    }

    // 3. TypeScript compiler syntactic check (tsc --noEmit equivalent) across written TS/TSX files
    if (tsFilePaths.length > 0) {
      checksRun.push('typescript-syntactic-diagnostics');
      const compilerOptions: ts.CompilerOptions = {
        noEmit: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        jsx: ts.JsxEmit.React,
        allowJs: true,
        skipLibCheck: true,
      };
      const host = ts.createCompilerHost(compilerOptions);
      const program = ts.createProgram(tsFilePaths, compilerOptions, host);
      for (const sf of program.getSourceFiles()) {
        if (!sf.fileName.startsWith(tempRoot)) continue;
        const rel = path.relative(tempRoot, sf.fileName).replace(/\\/g, '/');
        const diags = program.getSyntacticDiagnostics(sf);
        for (const diag of diags) {
          const lineNum = diag.start !== undefined
            ? sf.getLineAndCharacterOfPosition(diag.start).line + 1
            : 1;
          errors.push({
            file: rel,
            line: lineNum,
            message: ts.flattenDiagnosticMessageText(diag.messageText, '\n'),
            rule: 'tsc-syntax',
          });
        }
      }
      checksRun.push('esbuild-transform');
    }

    // 4. Cross-file route & mount audit
    const homeEntry = writtenFiles.find(f => /HomePage\.(tsx|jsx)$/i.test(f.relPath));
    const appPagesEntry = writtenFiles.find(f => /AppPages\.(tsx|jsx)$/i.test(f.relPath));
    const indexEntry = writtenFiles.find(f => /(^|\/)index\.html$/i.test(f.relPath));

    const exportedComponents = new Set<string>();
    const combinedPages = `${homeEntry?.content || ''}\n${appPagesEntry?.content || ''}`;
    for (const m of combinedPages.matchAll(/(?:export\s+(?:default\s+)?function|function|const|class)\s+([A-Z][A-Za-z0-9_$]*)\b/g)) {
      exportedComponents.add(m[1].toLowerCase());
    }

    if (manifest?.routes) {
      for (const r of manifest.routes) {
        if (!exportedComponents.has(r.componentName.toLowerCase())) {
          errors.push({
            file: r.filePath || 'src/pages/AppPages.tsx',
            line: 1,
            message: `Manifest route "${r.route}" maps to component "${r.componentName}", which is missing from exported components.`,
            rule: 'manifest-route-missing-component',
          });
        }
      }
    }

    const navRoutes = new Set<string>();
    const allNavText = writtenFiles.filter(f => /\.(html|tsx|jsx|ts|js)$/i.test(f.relPath)).map(f => f.content).join('\n');
    for (const m of allNavText.matchAll(/(?:__AVERIA_NAVIGATE__|__AVERIA_APP__\.navigate|__AVERIA_ROUTER__\.navigate|nav)\(\s*['"](\/[a-zA-Z0-9_-]*)['"]/g)) {
      if (m[1] && m[1] !== '/') navRoutes.add(m[1].toLowerCase());
    }
    for (const m of (indexEntry?.content || '').matchAll(/href=['"]#(\/[a-zA-Z0-9_-]+)['"]/g)) {
      if (m[1] && m[1] !== '/') navRoutes.add(m[1].toLowerCase());
    }
    for (const routePath of navRoutes) {
      const seg = routePath.replace(/^\//, '').split('/')[0];
      const inManifest = manifest?.routes?.some(r => r.route.toLowerCase() === routePath);
      const hasMatch = Array.from(exportedComponents).some(c => c === seg || c === `${seg}page` || c === `${seg}view` || c.includes(seg));
      if (!inManifest && !hasMatch && appPagesEntry) {
        errors.push({
          file: appPagesEntry.relPath,
          line: 1,
          message: `Route "${routePath}" referenced in UI navigation has no matching page component in ${appPagesEntry.relPath}.`,
          rule: 'cross-file-unmapped-nav-route',
        });
      }
    }

    if (!indexEntry) {
      errors.push({
        file: 'index.html',
        line: 1,
        message: 'Missing index.html entry file.',
        rule: 'missing-index-html',
      });
    }

    return {
      ok: errors.length === 0,
      errors,
      checksRun,
      workspaceId,
    };
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

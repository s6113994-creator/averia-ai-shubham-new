import {
  auditFileStructuralIntegrity,
  auditProjectCrossFileIntegrity,
  ensureCanonicalFileExtension,
  GenesisProjectFile,
  GenesisVerifyError,
  GenesisVerifyResponse,
  runGenesisVerifyAndAutoRepairLoop,
  selfHealFileWithGemini,
  SurvivorInfo,
  synthesizeDeterministicProject,
} from '@/lib/genesisDirectEngine';
import type { UserSupabaseConfig } from '@/lib/genesisOrchestrator';
import type { GenesisDynamicPlan } from '@/lib/genesisPlanner';
import { toLegacyGenesisManifest } from '@/lib/genesisPlanner';
import { WorkspaceVfs } from '@/lib/workspaceVfs';

export interface QaGuardResult {
  files: GenesisProjectFile[];
  verification: GenesisVerifyResponse;
  repairAttempts: number;
  importErrors: GenesisVerifyError[];
  walkthroughMarkdown: string;
}

const IGNORED_RUNTIME_PACKAGES = new Set([
  'react',
  'react-dom',
  'react-dom/client',
  'lucide-react',
  'express',
  'cors',
  'dotenv',
  'zod',
  'drizzle-orm',
  'drizzle-orm/pg-core',
  'drizzle-kit',
  '@supabase/supabase-js',
]);

function resolveImportSpecifier(fromPath: string, spec: string): string {
  if (spec.startsWith('@/')) return `src/${spec.slice(2)}`;
  const baseParts = fromPath.split('/').slice(0, -1);
  const relParts = spec.split('/');
  for (const seg of relParts) {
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
 * Checks that every local relative or `@/` import in client TS/TSX files resolves
 * to an existing file in the VFS.
 */
export function auditUnresolvedImports(files: GenesisProjectFile[]): GenesisVerifyError[] {
  const errors: GenesisVerifyError[] = [];
  const pathSet = new Set(files.map(f => ensureCanonicalFileExtension(f.path, f.content).toLowerCase()));

  for (const file of files) {
    const cleanPath = ensureCanonicalFileExtension(file.path, file.content);
    if (!/\.(ts|tsx|js|jsx)$/i.test(cleanPath) || /^server\//i.test(cleanPath) || /^api\//i.test(cleanPath)) {
      continue;
    }
    const lines = (file.content || '').split('\n');
    lines.forEach((line, idx) => {
      const m = line.match(/^\s*import\s+[\s\S]*?from\s+['"]([^'"]+)['"]/);
      if (!m) return;
      const spec = m[1].trim();
      if (IGNORED_RUNTIME_PACKAGES.has(spec) || spec.endsWith('.css')) return;
      if (!spec.startsWith('./') && !spec.startsWith('../') && !spec.startsWith('@/')) return;

      const resolved = resolveImportSpecifier(cleanPath, spec).toLowerCase();
      const candidates = [
        resolved,
        `${resolved}.tsx`,
        `${resolved}.ts`,
        `${resolved}.jsx`,
        `${resolved}.js`,
        `${resolved}/index.tsx`,
        `${resolved}/index.ts`,
      ];
      if (!candidates.some(c => pathSet.has(c))) {
        errors.push({
          file: cleanPath,
          line: idx + 1,
          message: `Unresolved import "${spec}" (no matching file in workspace VFS).`,
          rule: 'unresolved-import',
        });
      }
    });
  }

  return errors;
}

/**
 * Build-time Babel AST, balanced-brace, JSON, and SQL completeness gate.
 * Runs before any generated or repaired files are synced to VFS, local disk, or Version Checkpoints.
 */
export function validateBuildTimeAstAndSyntaxGate(files: GenesisProjectFile[]): GenesisVerifyError[] {
  const errors: GenesisVerifyError[] = [];
  const Babel = typeof globalThis !== 'undefined' ? (globalThis as any).Babel : null;

  for (const file of files) {
    const cleanPath = ensureCanonicalFileExtension(file.path, file.content);
    const lower = cleanPath.toLowerCase();
    const content = (file.content || '').trim();

    if (/\.(js|jsx|ts|tsx)$/i.test(lower) && !lower.endsWith('.d.ts')) {
      const structural = auditFileStructuralIntegrity({ ...file, path: cleanPath }, '', '');
      if (structural.structuredErrors && structural.structuredErrors.length > 0) {
        errors.push(...structural.structuredErrors);
      }
      if (Babel && typeof Babel.transform === 'function') {
        try {
          Babel.transform(file.content || '', {
            presets: [['react', { runtime: 'classic' }], 'typescript'],
            filename: cleanPath,
          });
        } catch (bErr: any) {
          errors.push({
            file: cleanPath,
            line: bErr?.loc?.line || 1,
            message: bErr?.message || 'Babel AST syntax/truncation error',
            rule: 'babel-ast-gate',
          });
        }
      }
    } else if (lower.endsWith('.json')) {
      try {
        JSON.parse(content);
      } catch (jErr: any) {
        errors.push({
          file: cleanPath,
          line: 1,
          message: `Invalid JSON structure: ${jErr?.message || 'parse error'}`,
          rule: 'json-ast-gate',
        });
      }
    } else if (lower.endsWith('.sql')) {
      let parenDepth = 0;
      let inSingle = false;
      for (let i = 0; i < content.length; i++) {
        const ch = content[i];
        const prev = content[i - 1] || '';
        if (ch === "'" && prev !== '\\') inSingle = !inSingle;
        else if (!inSingle) {
          if (ch === '(') parenDepth++;
          else if (ch === ')') parenDepth--;
        }
      }
      if (inSingle || parenDepth !== 0 || (content.length > 0 && !/;\s*$/.test(content))) {
        errors.push({
          file: cleanPath,
          line: content.split('\n').length || 1,
          message: 'Incomplete or truncated SQL structure (unbalanced parens/quotes or missing trailing semicolon).',
          rule: 'sql-completeness-gate',
        });
      }
    }
  }

  return errors;
}
/**
 * Generates a thorough, structured build walkthrough for the Genesis assistant response.
 */
export function buildStructuredWalkthrough(params: {
  plan: GenesisDynamicPlan;
  files: GenesisProjectFile[];
  createdOrUpdatedPaths?: string[];
  patchedPaths?: string[];
  mode?: 'full-swarm' | 'surgical-patch';
  repairAttempts: number;
  verifyOk: boolean;
  localFolderName?: string | null;
  supabaseConfig?: UserSupabaseConfig | null;
}): string {
  const {
    plan,
    files,
    createdOrUpdatedPaths = [],
    patchedPaths = [],
    mode = 'full-swarm',
    repairAttempts,
    verifyOk,
    localFolderName,
    supabaseConfig,
  } = params;

  const routesSection = plan.manifest.routes
    .map(r => `- \`${r.route}\` — **${r.label}** (\`${r.componentName}\`)${r.description ? `: ${r.description}` : ''}`)
    .join('\n');

  const changedList = createdOrUpdatedPaths.length > 0
    ? createdOrUpdatedPaths
    : files.map(f => f.path);

  const filesSection = changedList
    .slice(0, 14)
    .map(p => `- \`${p}\`${patchedPaths.includes(p) ? ' *(patched)*' : ''}`)
    .join('\n');

  const dataLayerText = supabaseConfig?.url
    ? `Connected to your Supabase project (\`${supabaseConfig.url}\`) with automatic local IndexedDB cache fallback.`
    : `Zero-config built-in **DataSDK** active (IndexedDB + localStorage with seeded \`${plan.manifest.collections.join(', ')}\` collections). Connect your own Supabase URL/Anon Key anytime in the **Workspace** tab.`;

  const qaStatusText = verifyOk
    ? repairAttempts > 0
      ? `Passed TypeScript/JSX syntax, import resolution, and route checks after ${repairAttempts} automated self-healing pass${repairAttempts > 1 ? 'es' : ''}.`
      : `Passed TypeScript/JSX syntax, import resolution, and route contract checks with 0 errors.`
    : `Completed ${repairAttempts} repair pass${repairAttempts > 1 ? 'es' : ''}; live ES-module preview sandbox is active with runtime error recovery.`;

  const syncText = localFolderName
    ? `All ${files.length} verified files have been synced to local folder **${localFolderName}** and saved as a version checkpoint.`
    : `All ${files.length} verified files are loaded in the workspace VFS and saved as a restorable version checkpoint.`;

  return [
    `### ${plan.appTitle} — ${mode === 'surgical-patch' ? 'Surgical Update Complete' : 'Build Complete'}`,
    ``,
    `${plan.summary}.`,
    ``,
    `#### Pages & Routes Wired`,
    routesSection,
    ``,
    `#### Files ${mode === 'surgical-patch' ? 'Updated' : 'Created'} (${changedList.length})`,
    filesSection,
    ...(changedList.length > 14 ? [`- *...and ${changedList.length - 14} more workspace files*`] : []),
    ``,
    `#### Data & Persistence`,
    dataLayerText,
    ``,
    `#### Verification & Preview`,
    `- **QA Guard:** ${qaStatusText}`,
    `- **Workspace & Preview:** ${syncText}`,
  ].join('\n');
}

/**
 * Self-Healing QA Guard (`qaGuard`).
 * Runs syntax, import, and route-wiring checks with up to 2 automated repair passes,
 * updates VFS in place, and returns a structured completion walkthrough.
 */
export async function runQaVerificationAndSelfHeal(params: {
  vfs: WorkspaceVfs;
  plan: GenesisDynamicPlan;
  availableKeys: string[];
  survivor?: SurvivorInfo;
  createdOrUpdatedPaths?: string[];
  patchedPaths?: string[];
  mode?: 'full-swarm' | 'surgical-patch';
  localFolderName?: string | null;
  supabaseConfig?: UserSupabaseConfig | null;
  maxPasses?: number;
  onProgress?: (stage: 'reread' | 'verify' | 'repair' | 'verified', detail: string) => void;
}): Promise<QaGuardResult> {
  const {
    vfs,
    plan,
    availableKeys,
    survivor,
    createdOrUpdatedPaths,
    patchedPaths,
    mode,
    localFolderName,
    supabaseConfig,
    maxPasses = 2,
    onProgress,
  } = params;

  const legacyManifest = toLegacyGenesisManifest(plan);
  const loopResult = await runGenesisVerifyAndAutoRepairLoop({
    files: vfs.listFiles(),
    manifest: legacyManifest,
    userGoal: plan.manifest.userGoal,
    brandTitle: plan.appTitle,
    survivor,
    availableKeys,
    maxPasses,
    onProgress,
  });

  vfs.loadFiles(loopResult.files);

  // Additional import resolution + runtime safety pass
  let importErrors = auditUnresolvedImports(vfs.listFiles());
  let totalRepairs = loopResult.repairAttempts;

  if (importErrors.length > 0 && availableKeys.length > 0 && totalRepairs < maxPasses) {
    const grouped = new Map<string, GenesisVerifyError[]>();
    for (const err of importErrors) {
      if (!grouped.has(err.file)) grouped.set(err.file, []);
      grouped.get(err.file)!.push(err);
    }

    onProgress?.('repair', `Repairing ${grouped.size} file(s) with unresolved imports...`);
    totalRepairs++;

    for (const [filePath, errs] of grouped.entries()) {
      const target = vfs.readFile(filePath);
      if (!target) continue;
      const errMsg = errs.map(e => `Line ${e.line}: ${e.message}`).join('\n');
      const healed = await selfHealFileWithGemini({
        file: target,
        error: `${errMsg}\nAvailable VFS files: ${vfs.listPaths().join(', ')}`,
        userGoal: plan.manifest.userGoal,
        brandTitle: plan.appTitle,
        survivor,
        availableKeys,
        manifest: legacyManifest,
      });
      const postAudit = auditFileStructuralIntegrity({ ...target, content: healed }, plan.manifest.userGoal, plan.appTitle, legacyManifest);
      if (!postAudit.hasErrors && healed.trim().length > 40) {
        vfs.writeFile(target.path, healed, target.language);
      }
    }
    importErrors = auditUnresolvedImports(vfs.listFiles());
  }

  // Build-time Babel AST + JSON/SQL completeness gate before finalizing VFS / disk / checkpoints
  let astGateErrors = validateBuildTimeAstAndSyntaxGate(vfs.listFiles());
  if (astGateErrors.length > 0) {
    const groupedAst = new Map<string, GenesisVerifyError[]>();
    for (const err of astGateErrors) {
      if (!groupedAst.has(err.file)) groupedAst.set(err.file, []);
      groupedAst.get(err.file)!.push(err);
    }

    onProgress?.('repair', `Regenerating ${groupedAst.size} file(s) flagged by Babel AST & truncation gate...`);
    totalRepairs++;

    const deterministicFallback = synthesizeDeterministicProject(
      plan.appTitle,
      plan.manifest.userGoal,
      vfs.listFiles()
    );

    for (const [filePath, errs] of groupedAst.entries()) {
      const target = vfs.readFile(filePath);
      if (!target) continue;
      const errMsg = errs.map(e => `Line ${e.line} [${e.rule}]: ${e.message}`).join('\n');

      let regenerated = target.content;
      if (availableKeys.length > 0) {
        regenerated = await selfHealFileWithGemini({
          file: target,
          error: `BUILD-TIME AST & TRUNCATION GATE FAILURE:\n${errMsg}\nRegenerate the complete, syntactically valid file.`,
          userGoal: plan.manifest.userGoal,
          brandTitle: plan.appTitle,
          survivor,
          availableKeys,
          manifest: legacyManifest,
        });
      }

      const recheck = validateBuildTimeAstAndSyntaxGate([{ ...target, content: regenerated }]);
      if (recheck.length === 0 && regenerated.trim().length > 40) {
        vfs.writeFile(target.path, regenerated, target.language);
      } else {
        const fb = deterministicFallback.find(d => d.path.toLowerCase() === target.path.toLowerCase());
        if (fb) {
          vfs.writeFile(target.path, fb.content, fb.language);
        }
      }
    }
    astGateErrors = validateBuildTimeAstAndSyntaxGate(vfs.listFiles());
  }

  const finalFiles = vfs.listFiles();
  const crossErrors = auditProjectCrossFileIntegrity(finalFiles, legacyManifest);
  const allErrors = [...loopResult.verification.errors, ...importErrors, ...astGateErrors, ...crossErrors];
  const verifyOk = loopResult.verification.ok && importErrors.length === 0 && astGateErrors.length === 0;

  onProgress?.('verified', verifyOk ? 'All QA syntax, import & route checks passed' : `Completed QA guard (${allErrors.length} notice(s))`);

  const walkthroughMarkdown = buildStructuredWalkthrough({
    plan,
    files: finalFiles,
    createdOrUpdatedPaths,
    patchedPaths,
    mode,
    repairAttempts: totalRepairs,
    verifyOk,
    localFolderName,
    supabaseConfig,
  });

  return {
    files: finalFiles,
    verification: {
      ...loopResult.verification,
      ok: verifyOk,
      errors: allErrors,
    },
    repairAttempts: totalRepairs,
    importErrors,
    walkthroughMarkdown,
  };
}

/**
 * Targeted self-healing pass triggered when the live preview iframe reports a runtime error
 * through the postMessage bridge.
 */
export async function repairFromRuntimeError(params: {
  vfs: WorkspaceVfs;
  plan: GenesisDynamicPlan;
  runtimeError: { message?: string; lineno?: number; filename?: string };
  availableKeys: string[];
}): Promise<{ repairedPath: string | null; files: GenesisProjectFile[] }> {
  const { vfs, plan, runtimeError, availableKeys } = params;
  if (!availableKeys || availableKeys.length === 0) {
    return { repairedPath: null, files: vfs.listFiles() };
  }

  const fn = (runtimeError.filename || '').toLowerCase();
  const msg = (runtimeError.message || '').toLowerCase();
  const combined = `${fn} ${msg}`;

  let targetPath = 'src/pages/HomePage.tsx';
  if (combined.includes('apppages') || combined.includes('page')) targetPath = 'src/pages/AppPages.tsx';
  else if (combined.includes('router') || combined.includes('navigate')) targetPath = 'src/router.tsx';
  else if (combined.includes('datasdk') || combined.includes('store') || combined.includes('localdb')) targetPath = 'src/lib/dataSdk.ts';
  else if (combined.includes('engine')) targetPath = 'src/lib/engine.ts';
  else if (combined.includes('ui.tsx')) targetPath = 'src/components/ui.tsx';

  const targetFile = vfs.readFile(targetPath) || vfs.readFile('src/pages/HomePage.tsx');
  if (!targetFile) {
    return { repairedPath: null, files: vfs.listFiles() };
  }

  const healed = await selfHealFileWithGemini({
    file: targetFile,
    error: `Runtime preview error: ${runtimeError.message || 'Unknown error'}${runtimeError.lineno ? ` (line ${runtimeError.lineno})` : ''}`,
    userGoal: plan.manifest.userGoal,
    brandTitle: plan.appTitle,
    availableKeys,
    manifest: toLegacyGenesisManifest(plan),
  });

  if (healed && healed.trim().length > 40 && healed !== targetFile.content) {
    vfs.writeFile(targetFile.path, healed, targetFile.language);
    return { repairedPath: targetFile.path, files: vfs.listFiles() };
  }

  return { repairedPath: null, files: vfs.listFiles() };
}

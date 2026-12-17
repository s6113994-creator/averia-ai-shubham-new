import { describe, it, expect, vi, afterEach } from 'vitest';
import * as genesisDirectEngine from '@/lib/genesisDirectEngine';
import {
  ensureCanonicalFileExtension,
  buildGenesisManifestContract,
  classifyGenesisIntent,
  getPrimaryCodeModel,
  auditFileStructuralIntegrity,
  auditProjectCrossFileIntegrity,
  extractFencedProjectFiles,
  synthesizeDeterministicProject,
  runGenesisVerifyAndAutoRepairLoop,
  validateCustomGeminiKey,
  maskGeminiKey,
  KNOWN_GEMINI_MODELS,
  fetchAvailableModelsForCustomKey,
} from '@/lib/genesisDirectEngine';
import {
  buildPromptDrivenFallbackPlan,
  sanitizePromptForTitle,
} from '@/lib/genesisPlanner';
import {
  WorkspaceVfs,
  extractFilePatchesFromOutput,
} from '@/lib/workspaceVfs';
import {
  buildZeroConfigDataSdkRuntimeScript,
  clearOrchestratorKeyCooldowns,
  getHealthyOrchestratorKeys,
  isKeyInCooldown,
  KEY_429_COOLDOWN_MS,
  MAX_429_RETRIES,
  streamWith429CooldownAndRetry,
  validateSupabaseCredentials,
  verifyAndConnectSupabase,
} from '@/lib/genesisOrchestrator';
import { buildPreviewSandboxHtml } from '@/lib/previewSandbox';
import {
  auditUnresolvedImports,
  buildStructuredWalkthrough,
  runPreSyncValidationGate,
  validateBuildTimeAstAndSyntaxGate,
} from '@/lib/qaGuard';

describe('Genesis Architecture & Verification Pipeline', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces explicit canonical file extensions on extensionless paths', () => {
    expect(ensureCanonicalFileExtension('router')).toBe('src/router.tsx');
    expect(ensureCanonicalFileExtension('AppPages')).toBe('src/pages/AppPages.tsx');
    expect(ensureCanonicalFileExtension('HomePage')).toBe('src/pages/HomePage.tsx');
    expect(ensureCanonicalFileExtension('dataSdk')).toBe('src/lib/dataSdk.ts');
    expect(ensureCanonicalFileExtension('engine')).toBe('src/lib/engine.ts');
    expect(ensureCanonicalFileExtension('qaGuard')).toBe('src/lib/qaGuard.ts');
    expect(ensureCanonicalFileExtension('ui')).toBe('src/components/ui.tsx');
    expect(ensureCanonicalFileExtension('index', '<!DOCTYPE html><html></html>')).toBe('index.html');
    expect(ensureCanonicalFileExtension('schema', 'CREATE TABLE x (id UUID);')).toBe('schema.sql');
  });

  it('detects mid-line truncation, duplicate declarations, ReactDOM.render, and JSX class=', () => {
    const truncated = auditFileStructuralIntegrity(
      { path: 'src/lib/engine.ts', content: 'export class GameEngine {\n  update(car: any) {\n    car.' },
      'Build a racing game',
      'NitroRush'
    );
    expect(truncated.hasErrors).toBe(true);
    expect(truncated.issues.some(i => i.includes('brace') || i.includes('truncated'))).toBe(true);

    const duplicated = auditFileStructuralIntegrity(
      { path: 'src/lib/dataSdk.ts', content: 'const store = 1;\nconst store = 2;\nexport default store;\nexport default store;' },
      'Build an app',
      'TestApp'
    );
    expect(duplicated.hasErrors).toBe(true);
    expect(duplicated.issues.some(i => i.includes('Duplicate top-level declaration'))).toBe(true);

    const legacyRender = auditFileStructuralIntegrity(
      { path: 'src/router.tsx', content: 'function mount() { ReactDOM.render(<App />, document.getElementById("app")); }\nwindow.__AVERIA_APP__ = {};' },
      'Build an app',
      'TestApp'
    );
    expect(legacyRender.hasErrors).toBe(true);
    expect(legacyRender.issues.some(i => i.includes('ReactDOM.render'))).toBe(true);

    const badJsx = auditFileStructuralIntegrity(
      { path: 'src/pages/HomePage.tsx', content: 'export function HomePage() { return <div class="p-4">Hi</div>; }\nwindow.HomePage = HomePage;' },
      'Build an app',
      'TestApp'
    );
    expect(badJsx.hasErrors).toBe(true);
    expect(badJsx.issues.some(i => i.includes('className='))).toBe(true);
  });

  it('deduplicates re-emitted files atomically in extractFencedProjectFiles', () => {
    const raw = [
      '===FILE: src/lib/engine===',
      'export const version = 1;',
      '===END_FILE===',
      '===FILE: src/lib/engine.ts===',
      'export const version = 2;\nexport function tick() { return version; }',
      '===END_FILE===',
    ].join('\n');

    const files = extractFencedProjectFiles(raw);
    expect(files).toHaveLength(1);
    expect(files[0].path).toBe('src/lib/engine.ts');
    expect(files[0].content).toContain('version = 2');
    expect(files[0].content).not.toContain('version = 1');
  });

  it('enforces manifest 1-to-1 route coverage in cross-file audit and forbids monolithic AppPages.tsx', () => {
    const manifest = buildGenesisManifestContract('Build a racing car game with garage', 'ApexDrift');
    const garageRoute = manifest.routes.find(r => r.route === '/garage' && r.componentName === 'GaragePage');
    expect(garageRoute).toBeTruthy();
    expect(garageRoute?.filePath).toBe('src/pages/GaragePage.tsx');

    const errors = auditProjectCrossFileIntegrity(
      [
        { path: 'index.html', content: '<html><body><main id="app"></main></body></html>' },
        { path: 'src/pages/HomePage.tsx', content: 'export function HomePage() { return <div>Race</div>; }' },
        { path: 'src/pages/SettingsPage.tsx', content: 'export function SettingsPage() { return <div>Settings</div>; }' },
      ],
      manifest
    );
    expect(errors.some(e => e.message.includes('GaragePage'))).toBe(true);

    const monoAudit = auditFileStructuralIntegrity(
      { path: 'src/pages/AppPages.tsx', content: 'export function ExplorePage() { return <div>Explore</div>; }' },
      'Build an app',
      'TestApp'
    );
    expect(monoAudit.structuredErrors.some(e => e.rule === 'monolithic-pages-forbidden')).toBe(true);
  });

  it('runs verify + auto-repair loop when /api/genesis/verify reports a truncated file', async () => {
    const manifest = buildGenesisManifestContract('Build a task tracker app', 'TaskFlow');
    const goodFiles = synthesizeDeterministicProject('TaskFlow', 'Build a task tracker app');
    const brokenFiles = goodFiles.map(f =>
      f.path === 'src/pages/HomePage.tsx'
        ? { ...f, content: 'export function HomePage() { return <div>Broken' }
        : f
    );

    let callCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/genesis/verify')) {
        callCount++;
        if (callCount === 1) {
          return new Response(
            JSON.stringify({
              ok: false,
              errors: [{ file: 'src/pages/HomePage.tsx', line: 1, message: 'Unexpected end of file', rule: 'esbuild-syntax' }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ ok: true, errors: [], checksRun: ['tsc', 'esbuild'] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    const result = await runGenesisVerifyAndAutoRepairLoop({
      files: brokenFiles,
      manifest,
      userGoal: 'Build a task tracker app',
      brandTitle: 'TaskFlow',
      availableKeys: [],
      maxPasses: 2,
    });

    expect(result.verification.ok).toBe(true);
    expect(result.repairAttempts).toBe(1);
    const repairedHome = result.files.find(f => f.path === 'src/pages/HomePage.tsx');
    expect(repairedHome?.content).toContain('export default HomePage');
  });

  it('builds prompt-driven plans without game-loop tasks on non-game prompts and sanitizes raw code', () => {
    const plan = buildPromptDrivenFallbackPlan({
      userPrompt: 'Build a personal portfolio website with case studies and contact form',
      folderName: 'my-portfolio',
    });
    expect(plan.manifest.isGame).toBe(false);
    expect(plan.manifest.domain).toBe('portfolio');
    expect(plan.manifest.routes.some(r => r.route === '/projects')).toBe(true);
    expect(plan.manifest.routes.some(r => r.route === '/cart')).toBe(false);
    expect(plan.tasks.some(t => /game|snake|loop/i.test(t.label))).toBe(false);
    expect(sanitizePromptForTitle('```tsx\nconst x = 1;\n```\nBuild fitness tracker')).toBe('fitness tracker');
  });

  it('supports surgical search-and-replace diff patching in WorkspaceVfs', () => {
    const vfs = new WorkspaceVfs([
      { path: 'src/pages/HomePage.tsx', content: 'export function HomePage() {\n  return <h1>Hello Old</h1>;\n}\n' },
    ]);
    const rawPatch = `===PATCH: src/pages/HomePage.tsx===
<<<SEARCH
  return <h1>Hello Old</h1>;
===REPLACE
  return <h1>Hello Upgraded</h1>;
>>>
===END_PATCH===`;

    const parsed = extractFilePatchesFromOutput(rawPatch);
    expect(parsed).toHaveLength(1);
    const res = vfs.patchFile(parsed[0].path, parsed[0].patches);
    expect(res.ok).toBe(true);
    expect(res.appliedCount).toBe(1);
    expect(vfs.readFile('src/pages/HomePage.tsx')?.content).toContain('Hello Upgraded');
  });

  it('compiles ES module preview sandbox without raw try/MODULE code leaks and injects DataSDK + error bridge', () => {
    const plan = buildPromptDrivenFallbackPlan({ userPrompt: 'Build a task tracker' });
    const files = synthesizeDeterministicProject('TaskFlow', 'Build a task tracker');
    const validAnonJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' + 'a'.repeat(60) + '.' + 'b'.repeat(40);
    const html = buildPreviewSandboxHtml({
      files,
      plan,
      supabaseConfig: { url: 'https://demo.supabase.co', anonKey: validAnonJwt },
    });

    expect(html).not.toContain('try {\n  // === MODULE:');
    expect(html).toContain('id="averia-vfs-payload"');
    expect(html).toContain('data-averia-esm-loader="true"');
    expect(html).toContain('AVERIA_RUNTIME_ERROR');
    expect(html).toContain('https://demo.supabase.co');

    const sdkScript = buildZeroConfigDataSdkRuntimeScript(plan, null);
    expect(sdkScript).toContain('window.DataSDK = sdk');
    expect(sdkScript).toContain('averia_app_db_');
  });

  it('audits unresolved imports and builds a thorough structured walkthrough', () => {
    const importErrs = auditUnresolvedImports([
      { path: 'src/pages/HomePage.tsx', content: `import React from 'react';\nimport { Missing } from './doesNotExist';\nexport default function HomePage() { return null; }` },
    ]);
    expect(importErrs).toHaveLength(1);
    expect(importErrs[0].rule).toBe('unresolved-import');

    const plan = buildPromptDrivenFallbackPlan({ userPrompt: 'Build a CRM dashboard', folderName: 'crm-app' });
    const walkthrough = buildStructuredWalkthrough({
      plan,
      files: [{ path: 'src/pages/HomePage.tsx', content: 'export default function HomePage() { return null; }' }],
      createdOrUpdatedPaths: ['src/pages/HomePage.tsx'],
      repairAttempts: 0,
      verifyOk: true,
      localFolderName: 'crm-app',
    });
    expect(walkthrough).toContain('Pages & Routes Wired');
    expect(walkthrough).toContain('Files Created');
    expect(walkthrough).toContain('crm-app');
  });

  it('registers react/jsx-runtime virtual modules, classic Babel preset, bare package stubs, and strips double headers/css links', () => {
    const plan = buildPromptDrivenFallbackPlan({ userPrompt: 'Build a store app' });
    const files = [
      {
        path: 'index.html',
        content: `<!DOCTYPE html><html><head><link rel="stylesheet" href="/src/styles.css" /></head><body><header>Vite JSX Runtime Engine: RESOLVED</header><main id="app"></main></body></html>`,
      },
      { path: 'src/styles.css', content: 'body { background: #000; }' },
      {
        path: 'src/pages/HomePage.tsx',
        content: `import React from 'react';\nimport clsx from 'clsx';\nexport function HomePage() { return <div className={clsx('p-4')}><Navbar /></div>; }\nwindow.HomePage = HomePage;`,
      },
    ];
    const html = buildPreviewSandboxHtml({ files, plan });

    expect(html).toContain("'react/jsx-runtime'");
    expect(html).toContain("'react/jsx-dev-runtime'");
    expect(html).toContain("presets: [['react', { runtime: 'classic' }], 'typescript']");
    expect(html).toContain('createFallbackPkgStub');
    expect(html).not.toContain('href="/src/styles.css"');
    expect(html).not.toContain('Vite JSX Runtime Engine: RESOLVED');
  });

  it('classifies error-repair prompts and preserves existing appTitle, routes, and collections', () => {
    const existingFiles = [
      {
        path: 'manifest.json',
        content: JSON.stringify({
          appTitle: 'KalaKriti',
          userGoal: 'Handmade jewelry storefront in INR',
          isGame: false,
          collections: ['products', 'cart', 'orders'],
          routes: [
            { route: '/', label: 'Home', componentName: 'HomePage', filePath: 'src/pages/HomePage.tsx' },
            { route: '/cart', label: 'Cart', componentName: 'CartPage', filePath: 'src/pages/AppPages.tsx' },
          ],
        }),
      },
      { path: 'src/pages/HomePage.tsx', content: 'export function HomePage() { return <div>₹999</div>; }' },
      { path: 'src/router.tsx', content: 'export const router = {};' },
    ];

    const intent = classifyGenesisIntent({
      userPrompt: 'Compile / Module Error in src/pages/HomePage.tsx: Unterminated string constant fix thik karo',
      workspaceFiles: existingFiles,
    });
    expect(intent.mode).toBe('error-repair');
    expect(intent.isRepairOrEdit).toBe(true);
    expect(intent.detectedErrorFiles).toContain('src/pages/HomePage.tsx');

    const plan = buildPromptDrivenFallbackPlan({
      userPrompt: 'Compile / Module Error in src/pages/HomePage.tsx: Unterminated string constant',
      existingFiles,
      isFollowUpEdit: true,
    });
    expect(plan.appTitle).toBe('KalaKriti');
    expect(plan.manifest.collections).toEqual(['products', 'cart', 'orders']);
    expect(plan.manifest.isEditMode).toBe(true);
    expect(plan.manifest.patchTargets).toEqual(['src/pages/HomePage.tsx']);
    expect(getPrimaryCodeModel('gemini-3.5-flash-lite')).toBe('gemini-2.5-flash');
  });

  it('enforces build-time AST, JSON, and SQL completeness gate', () => {
    const errs = validateBuildTimeAstAndSyntaxGate([
      { path: 'src/pages/HomePage.tsx', content: 'export function HomePage() { const x = "unterminated' },
      { path: 'manifest.json', content: '{ "appTitle": "Broken"' },
      { path: 'schema.sql', content: 'CREATE TABLE items (id TEXT' },
    ]);
    expect(errs.length).toBeGreaterThanOrEqual(3);
    expect(errs.some(e => e.file === 'src/pages/HomePage.tsx')).toBe(true);
    expect(errs.some(e => e.file === 'manifest.json' && e.rule === 'json-ast-gate')).toBe(true);
    expect(errs.some(e => e.file === 'schema.sql' && e.rule === 'sql-completeness-gate')).toBe(true);
  });

  it('blocks pre-sync validation gate on unclosed JSX tags and validates Supabase & single Gemini key', async () => {
    const preSync = runPreSyncValidationGate({
      files: [
        { path: 'src/pages/CartPage.tsx', content: 'export function CartPage() { return (<div className="p-4"><span>Item); }\nwindow.CartPage = CartPage;' },
      ],
    });
    expect(preSync.ok).toBe(false);
    expect(preSync.brokenPaths).toContain('src/pages/CartPage.tsx');

    // Reject dummy Supabase credentials
    expect(validateSupabaseCredentials('s', '.').valid).toBe(false);
    const dummyHandshake = await verifyAndConnectSupabase('s', '.');
    expect(dummyHandshake.ok).toBe(false);

    // Valid Supabase credentials + live 200 handshake
    const fakeJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' + 'a'.repeat(60) + '.' + 'b'.repeat(40);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('[]', { status: 200 }));
    const realHandshake = await verifyAndConnectSupabase('https://myproject123.supabase.co', fakeJwt);
    expect(realHandshake.ok).toBe(true);
    expect(realHandshake.config?.url).toBe('https://myproject123.supabase.co');

    // Single custom Gemini API key validation & masking (AIza... or AQ...., length >= 30)
    expect(validateCustomGeminiKey('invalid-key').valid).toBe(false);
    expect(validateCustomGeminiKey('AIzaTooShort12345').valid).toBe(false);
    expect(validateCustomGeminiKey('AQ.TooShort12345').valid).toBe(false);
    const goodKey = 'AIzaSyD1234567890abcdefghijklmnopqrstuvwx';
    expect(validateCustomGeminiKey(goodKey).valid).toBe(true);
    const goodAqKey = 'AQ.Ab8R1234567890abcdefghijklmnopqrst';
    expect(validateCustomGeminiKey(goodAqKey).valid).toBe(true);
    expect(validateCustomGeminiKey('AIza' + 'a'.repeat(26)).valid).toBe(true);
    expect(validateCustomGeminiKey('AQ.' + 'b'.repeat(27)).valid).toBe(true);
    expect(maskGeminiKey(goodKey)).toBe('••••••••••••uvwx');
  });

  it('does NOT flag TypeScript generics like React.FC<TabsProps> as unclosed JSX tags and fetches custom key models', async () => {
    const validUiTsx = `import React from 'react';
export interface TabsProps { tabs: string[]; active: string; }
export const Tabs: React.FC<TabsProps> = ({ tabs, active }) => {
  const [selected, setSelected] = React.useState<string>(active);
  return <div className="flex gap-2">{tabs.map(t => <button key={t} onClick={() => setSelected(t)}>{t}</button>)}</div>;
};
window.UI = { Tabs };`;
    const gate = runPreSyncValidationGate({
      files: [{ path: 'src/components/ui.tsx', content: validUiTsx }],
    });
    expect(gate.ok).toBe(true);
    expect(gate.errors).toHaveLength(0);

    // Verify new models exist in KNOWN_GEMINI_MODELS
    const modelIds = KNOWN_GEMINI_MODELS.map(m => m.id);
    expect(modelIds).toContain('gemini-4-neon');
    expect(modelIds).toContain('gemini-4-carbon');
    expect(modelIds).toContain('gemini-4-hydrogen');
    expect(modelIds).toContain('gemini-4-argon');
    expect(modelIds).toContain('gemini-3.8-flash');
    expect(modelIds).toContain('gemini-3.7-flash');
    expect(modelIds).toContain('gemini-3.6-flash');
    expect(modelIds).toContain('gemini-3.1-pro');

    // Verify dynamic fetchAvailableModelsForCustomKey
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          models: [
            { name: 'models/gemini-4-neon', displayName: 'Gemini 4 Neon', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent'] },
          ],
        }),
        { status: 200 }
      )
    );
    const fetched = await fetchAvailableModelsForCustomKey('AIzaSyD1234567890abcdefghijklmnopqrstuvwx');
    expect(fetched.some(m => m.id === 'gemini-4-neon')).toBe(true);
    expect(fetched.some(m => m.id === 'gemini-3.8-flash')).toBe(true);
  });

  it('puts HTTP 429 keys into 60s cooldown and retries on next healthy key up to max 3 retries', async () => {
    clearOrchestratorKeyCooldowns();
    expect(KEY_429_COOLDOWN_MS).toBe(60_000);
    expect(MAX_429_RETRIES).toBe(3);

    const keys = ['AIzaKey1_00000000000000000000000', 'AIzaKey2_00000000000000000000000', 'AIzaKey3_00000000000000000000000', 'AIzaKey4_00000000000000000000000'];
    const usedKeys: string[] = [];

    const spy = vi.spyOn(genesisDirectEngine, 'streamGeminiPromptWithPool').mockImplementation(async (opts) => {
      const activeKey = opts.availableKeys[opts.keySlot ?? 0];
      usedKeys.push(activeKey);
      if (usedKeys.length <= 2) {
        const err: any = new Error('HTTP 429: Resource exhausted');
        err.status = 429;
        throw err;
      }
      return { text: 'ok', modelUsed: 'gemini-2.5-flash', apiKeyUsed: activeKey, keyIndexUsed: 0 };
    });

    const result = await streamWith429CooldownAndRetry({
      systemInstruction: 'sys',
      userPrompt: 'usr',
      availableKeys: keys,
      keySlot: 0,
    });

    expect(result.text).toBe('ok');
    expect(usedKeys).toEqual([keys[0], keys[1], keys[2]]);
    expect(isKeyInCooldown(keys[0])).toBe(true);
    expect(isKeyInCooldown(keys[1])).toBe(true);
    expect(isKeyInCooldown(keys[2])).toBe(false);
    expect(getHealthyOrchestratorKeys(keys)).toEqual([keys[2], keys[3]]);

    // Exhausting max 3 retries (1 initial + 3 retries = 4 calls) throws
    clearOrchestratorKeyCooldowns();
    let calls = 0;
    spy.mockImplementation(async () => {
      calls++;
      const err: any = new Error('HTTP 429');
      err.status = 429;
      throw err;
    });

    await expect(
      streamWith429CooldownAndRetry({
        systemInstruction: 'sys',
        userPrompt: 'usr',
        availableKeys: keys,
        keySlot: 0,
      })
    ).rejects.toThrow(/429/);
    expect(calls).toBe(4);
    clearOrchestratorKeyCooldowns();
  });
});

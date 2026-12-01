import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  ensureCanonicalFileExtension,
  buildGenesisManifestContract,
  auditFileStructuralIntegrity,
  auditProjectCrossFileIntegrity,
  extractFencedProjectFiles,
  synthesizeDeterministicProject,
  runGenesisVerifyAndAutoRepairLoop,
} from '@/lib/genesisDirectEngine';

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

  it('enforces manifest 1-to-1 route coverage in cross-file audit', () => {
    const manifest = buildGenesisManifestContract('Build a racing car game with garage', 'ApexDrift');
    expect(manifest.routes.some(r => r.route === '/garage' && r.componentName === 'GaragePage')).toBe(true);

    const errors = auditProjectCrossFileIntegrity(
      [
        { path: 'index.html', content: '<html><body><main id="app"></main></body></html>' },
        { path: 'src/pages/HomePage.tsx', content: 'export function HomePage() { return <div>Race</div>; }' },
        { path: 'src/pages/AppPages.tsx', content: 'export function SettingsPage() { return <div>Settings</div>; }' },
      ],
      manifest
    );
    expect(errors.some(e => e.message.includes('GaragePage'))).toBe(true);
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
});

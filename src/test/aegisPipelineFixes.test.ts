import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  AEGIS_CODE_MAX_TOKENS,
  AegisUnreachableError,
  callAegisEngine,
  readOpenAiStreamOrJson,
} from '@/services/aegisProvider';
import {
  AEGIS_CONTINUATION_SYSTEM_PROMPT,
  AEGIS_THINKING_POLICY,
  applySearchReplacePatch,
  buildQaFixBatchPrompt,
  buildTailContext,
  buildTargetedEditFixPrompt,
  detectCodeTruncation,
  parseSearchReplaceBlocks,
  routeAegisTaskMode,
  stitchCodeContinuation,
  stripAccidentalFileHeaderAndFences,
  validatePatchSafety,
} from '@/lib/aegisPipeline';
import { parseMultiFileCodeBlocks } from '@/lib/previewSandbox';
import {
  buildSessionContextForPrompt,
  extractLocalImportedDependencies,
  extractMentionedFilePaths,
  getActiveSessionBuffer,
  hydrateSessionBuffer,
  resetSessionBuffer,
  syncSessionFile,
} from '@/lib/aegisSessionBuffer';

describe('Aegis-14B Pipeline 6 Critical Architectural Fixes', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetSessionBuffer('test-chat');
  });

  // ── 1. SSE Streaming & No Blind 504 Retry Loop ──
  it('parses SSE stream with keep-alive comments and propagates proxy errors cleanly', async () => {
    const encoder = new TextEncoder();
    const sseBody = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(': connected\n\n'));
        controller.enqueue(encoder.encode(': keep-alive\n\n'));
        controller.enqueue(
          encoder.encode('data: {"model":"aegis-14b","choices":[{"delta":{"content":"const x = 1;"}}]}\n\n')
        );
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n')
        );
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    const res = await readOpenAiStreamOrJson(
      new Response(sseBody, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
      'aegis-14b'
    );
    expect(res.content).toBe('const x = 1;');
    expect(res.finishReason).toBe('stop');
  });

  it('does NOT blindly retry HTTP 504 Gateway Timeout', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('Gateway Timeout', { status: 504 })
    );

    await expect(
      callAegisEngine({
        messages: [{ role: 'user', content: 'Build app' }],
      })
    ).rejects.toThrow(AegisUnreachableError);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // ── 2. CREATE MODE vs EDIT / FIX MODE Router ──
  it('routes existing project fixes & edits to edit_fix mode and new projects to create mode', () => {
    expect(
      routeAegisTaskMode({ prompt: 'Build a task manager', existingFilesCount: 0 }).mode
    ).toBe('create');

    expect(
      routeAegisTaskMode({
        prompt: 'Fix this Sandpack preview runtime error in src/pages/OrderPage.tsx',
        existingFilesCount: 5,
      })
    ).toEqual({ mode: 'edit_fix', isErrorFix: true });

    expect(
      routeAegisTaskMode({
        prompt: 'Add a discount code input to CheckoutForm',
        existingFilesCount: 5,
      })
    ).toEqual({ mode: 'edit_fix', isErrorFix: false });

    expect(
      routeAegisTaskMode({
        prompt: 'Start over from scratch and build a brand new fitness tracker',
        existingFilesCount: 5,
      }).mode
    ).toBe('create');
  });

  // ── 3. Thinking ON/OFF Policy & max_tokens >= 8192 ──
  it('preserves strict thinking policy and 8192 code max_tokens', () => {
    expect(AEGIS_CODE_MAX_TOKENS).toBeGreaterThanOrEqual(8192);
    expect(AEGIS_THINKING_POLICY).toEqual({
      planner: true,
      codeBatch: false,
      autoContinue: false,
      editFixMode: true,
      qaFixBatch: true,
    });
    expect(AEGIS_CONTINUATION_SYSTEM_PROMPT).toContain('Continue EXACTLY from the very last character below');
  });

  // ── 4. Truncation Detection & Seamless Auto-Continue Stitching ──
  it('detects truncated code across length finish_reason, unclosed fence, braces, strings, and JSX tags', () => {
    expect(
      detectCodeTruncation({ code: 'export const a = 1;', filePath: 'src/a.ts', finishReason: 'length' }).truncated
    ).toBe(true);

    expect(
      detectCodeTruncation({
        code: 'export const a = 1;',
        filePath: 'src/a.ts',
        rawResponse: '```ts src/a.ts\nexport const a = 1;',
      }).reasons
    ).toContain('unclosed_code_fence');

    expect(
      detectCodeTruncation({
        code: 'export function Demo() {\n  return <div><span>Hello',
        filePath: 'src/Demo.tsx',
      }).truncated
    ).toBe(true);

    expect(
      detectCodeTruncation({
        code: 'export function Demo() {\n  return <div><span>Hello</span></div>;\n}\nexport default Demo;',
        filePath: 'src/Demo.tsx',
        finishReason: 'stop',
      }).truncated
    ).toBe(false);
  });

  it('extracts tail context and stitches continuation without duplicating overlap', () => {
    const partial = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join('\n');
    const tail = buildTailContext(partial, 40);
    expect(tail.split('\n')).toHaveLength(40);
    expect(tail).toContain('line 50');

    const stitched = stitchCodeContinuation(
      'export function Order() {\n  return <div className="p-4">Total:',
      '```tsx\nclassName="p-4">Total: $100</div>;\n}\n```'
    );
    expect(stitched).toBe('export function Order() {\n  return <div className="p-4">Total: $100</div>;\n}');
  });

  // ── 5. Targeted Edit/Fix & +1 QA Fix Batch Prompts ──
  it('builds targeted edit/fix and +1 QA fix batch prompts with only affected files', () => {
    const qaPrompt = buildQaFixBatchPrompt({
      brokenFiles: [{ path: 'src/pages/OrderPage.tsx', content: 'conststartIndex = 0;' }],
      compilerErrors: [{ file: 'src/pages/OrderPage.tsx', line: 1, message: 'Unexpected token' }],
    });
    expect(qaPrompt).toContain('src/pages/OrderPage.tsx:1');
    expect(qaPrompt).toContain('conststartIndex = 0;');

    const editPrompt = buildTargetedEditFixPrompt({
      userPrompt: 'Fix OrderPage error',
      isErrorFix: true,
      fileTreeText: '- src/pages/OrderPage.tsx',
      targetFiles: [{ path: 'src/pages/OrderPage.tsx', content: 'export default function OrderPage() {}' }],
      dependencyFiles: [{ path: 'src/types/order.ts', content: 'export type Order = { id: string };' }],
    });
    expect(editPrompt).toContain('<<<<<<< SEARCH');
    expect(editPrompt).toContain('DO NOT rewrite or overwrite whole files');
    expect(editPrompt).toContain('src/types/order.ts');
  });

  // ── 6. Active Chat Temporary Session Buffer ──
  it('hydrates, live-syncs, extracts target + imported deps, and resets session buffer on chat switch', () => {
    hydrateSessionBuffer({
      chatId: 'chat-1',
      projectFolderName: 'MyShop',
      messages: [
        { role: 'user', content: 'Create a store' },
        { role: 'assistant', content: '<think>plan</think>Created store files.' },
      ],
      files: [
        {
          path: 'src/pages/OrderPage.tsx',
          content: "import { Order } from '../types/order';\nexport default function OrderPage() { return null; }",
        },
        {
          path: 'src/types/order.ts',
          content: 'export interface Order { id: string; total: number; }',
        },
        {
          path: 'src/pages/AboutPage.tsx',
          content: 'export default function AboutPage() { return <div>About</div>; }',
        },
      ],
    });

    const buf = getActiveSessionBuffer();
    expect(buf.projectFolderName).toBe('MyShop');
    expect(buf.fileTree).toContain('src/pages/');
    expect(buf.fileTree).toContain('src/pages/OrderPage.tsx');

    syncSessionFile('src/pages/OrderPage.tsx', "import { Order } from '../types/order';\nexport default function OrderPage() { return <div>Updated</div>; }");

    const mentioned = extractMentionedFilePaths('Error in src/pages/OrderPage.tsx line 2', Object.keys(buf.files));
    expect(mentioned).toEqual(['src/pages/OrderPage.tsx']);

    const deps = extractLocalImportedDependencies(mentioned, getActiveSessionBuffer().files);
    expect(deps).toEqual(['src/types/order.ts']);

    const ctx = buildSessionContextForPrompt('Fix error in OrderPage.tsx');
    expect(ctx.targetFilePaths).toContain('src/pages/OrderPage.tsx');
    expect(ctx.dependencyFiles.map(d => d.path)).toEqual(['src/types/order.ts']);
    expect(ctx.promptContextBlock).toContain('MyShop');
    expect(ctx.promptContextBlock).toContain('Updated');
    expect(ctx.chatHistory[1].content).toBe('Created store files.');

    resetSessionBuffer('chat-2');
    expect(getActiveSessionBuffer().chatId).toBe('chat-2');
    expect(Object.keys(getActiveSessionBuffer().files)).toHaveLength(0);
  });

  // ── 7. Production Bug Fixes: SEARCH/REPLACE Patcher, Hard-Blocking Guard & Header/Fence Stripping ──
  it('parses and applies exact SEARCH/REPLACE patches leaving unrelated lines untouched', () => {
    const original = [
      "import React from 'react';",
      "import { Home } from 'lucide-react';",
      '',
      'export default function App() {',
      '  return <div><Home /><Github /></div>;',
      '}',
    ].join('\n');

    const modelOutput = `src/App.tsx
<<<<<<< SEARCH
import React from 'react';
import { Home } from 'lucide-react';
=======
import React from 'react';
import { Home, Github } from 'lucide-react';
>>>>>>> REPLACE`;

    const hunks = parseSearchReplaceBlocks(modelOutput);
    expect(hunks).toHaveLength(1);
    expect(hunks[0].filePath).toBe('src/App.tsx');

    const res = applySearchReplacePatch(original, hunks);
    expect(res.ok).toBe(true);
    expect(res.appliedCount).toBe(1);
    expect(res.content).toContain("import { Home, Github } from 'lucide-react';");
    expect(res.content).toContain('return <div><Home /><Github /></div>;');
  });

  it('hard-blocks bare filename stubs, catastrophic shrinkage, and syntax errors', () => {
    const largeOriginal = Array.from({ length: 40 }, (_, i) => `export const line${i} = ${i};`).join('\n');

    expect(
      validatePatchSafety({ filePath: 'src/App.tsx', originalContent: largeOriginal, nextContent: 'src/App.tsx' }).allowed
    ).toBe(false);

    expect(
      validatePatchSafety({ filePath: 'src/App.tsx', originalContent: largeOriginal, nextContent: 'export const x = 1;' }).allowed
    ).toBe(false);

    expect(
      validatePatchSafety({
        filePath: 'src/App.tsx',
        originalContent: largeOriginal,
        nextContent: largeOriginal,
        syntaxError: 'Unexpected token',
      }).allowed
    ).toBe(false);

    expect(
      validatePatchSafety({
        filePath: 'src/App.tsx',
        originalContent: largeOriginal,
        nextContent: `${largeOriginal}\nexport const line40 = 40;`,
      }).allowed
    ).toBe(true);
  });

  it('strips accidental bare filename headers and stray markdown fences in parser and auto-continue', () => {
    expect(
      stripAccidentalFileHeaderAndFences('```tsx\nsrc/App.tsx\nexport default function App() { return null; }\n```', 'src/App.tsx')
    ).toBe('export default function App() { return null; }');

    const parsed = parseMultiFileCodeBlocks('```tsx src/App.tsx\nsrc/App.tsx\nexport default function App() { return <div>OK</div>; }\n```');
    expect(parsed).toHaveLength(1);
    expect(parsed[0].content).toBe('export default function App() { return <div>OK</div>; }');
  });
});

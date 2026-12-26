import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  callAegisEngine,
  filterErrorMessagesFromHistory,
  stripThinkBlocksFromText,
} from '@/services/aegisProvider';
import {
  clearBuildCheckpoint,
  loadBuildCheckpoint,
  saveBuildCheckpoint,
} from '@/lib/buildCheckpoint';

describe('Selective Thinking, Think-Strip History & Build Checkpointing', () => {
  const memStore = new Map<string, string>();
  beforeEach(() => {
    vi.restoreAllMocks();
    memStore.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => { memStore.set(k, String(v)); },
      removeItem: (k: string) => { memStore.delete(k); },
      clear: () => { memStore.clear(); },
    });
  });

  it('strips <think>...</think> blocks and poisoned error messages from chat history', () => {
    const cleaned = stripThinkBlocksFromText(
      '<think>Long internal reasoning\nline 2</think>\nFinal clean answer.'
    );
    expect(cleaned).toBe('Final clean answer.');

    const history = filterErrorMessagesFromHistory([
      { role: 'user', content: 'Build a snake game' },
      { role: 'assistant', content: 'Aegis-14B is temporarily unreachable. Retry in a moment or switch to Genesis.' },
      { role: 'assistant', content: '<think>reasoning trace</think>Created src/App.tsx.' },
      { role: 'user', content: 'Add high score' },
    ]);
    expect(history).toHaveLength(3);
    expect(history[1].content).toBe('Created src/App.tsx.');
    expect(history[1].content).not.toContain('<think>');
  });

  it('sends chat_template_kwargs.enable_thinking=false only for normal code batches and true for debug/chat', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({ model: 'aegis-14b', choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await callAegisEngine({
      messages: [{ role: 'user', content: 'normal batch' }],
      enableThinking: false,
    });
    const batchBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(batchBody.payload.chat_template_kwargs).toEqual({ enable_thinking: false });

    await callAegisEngine({
      messages: [{ role: 'user', content: 'debug fix' }],
      enableThinking: true,
    });
    const debugBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(debugBody.payload.chat_template_kwargs).toEqual({ enable_thinking: true });
  });

  it('persists and resumes build checkpoint from exact failed batch index', () => {
    saveBuildCheckpoint({
      chatId: 'chat-123',
      userPrompt: 'Build a SaaS CRM',
      plannedFiles: ['src/types.ts', 'src/store.ts', 'src/Header.tsx', 'src/App.tsx'],
      completedFiles: { 'src/types.ts': 'export type Lead = { id: string };' },
      currentBatchIndex: 1,
      failedDueToError: true,
      updatedAt: new Date().toISOString(),
    });

    const loaded = loadBuildCheckpoint('chat-123');
    expect(loaded).not.toBeNull();
    expect(loaded!.plannedFiles).toHaveLength(4);
    expect(loaded!.currentBatchIndex).toBe(1);
    expect(loaded!.failedDueToError).toBe(true);
    expect(loaded!.completedFiles['src/types.ts']).toContain('export type Lead');

    clearBuildCheckpoint('chat-123');
    expect(loadBuildCheckpoint('chat-123')).toBeNull();
  });
});

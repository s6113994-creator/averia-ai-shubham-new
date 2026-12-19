import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  AEGIS_TIMEOUT_MS,
  parseAegisThinkTags,
  callAegisEngine,
  AegisUnreachableError,
  AEGIS_UNREACHABLE_MESSAGE,
} from '@/services/aegisProvider';
import {
  AVERIA_STUDIO_MODELS,
  DEFAULT_ACTIVE_MODEL,
} from '@/components/ai/ModelSelectorDropdown';

describe('Aegis Provider & Model Selector Rules', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('correctly parses and separates <think> reasoning tags from answer', () => {
    const raw = `<think>
Analyzing the project requirements.
Planning architecture.
</think>
Here is the completed code for your application.`;

    const parsed = parseAegisThinkTags(raw);
    expect(parsed.thinking).toContain('Analyzing the project requirements.');
    expect(parsed.thinking).toContain('Planning architecture.');
    expect(parsed.answer).toBe('Here is the completed code for your application.');
    expect(parsed.answer).not.toContain('<think>');
  });

  it('handles responses without think tags gracefully', () => {
    const raw = 'Simple direct answer';
    const parsed = parseAegisThinkTags(raw);
    expect(parsed.thinking).toBeNull();
    expect(parsed.answer).toBe('Simple direct answer');
  });

  it('handles unclosed <think> tag and strips stray <|User|> / <|Assistant|> tokens', () => {
    expect(AEGIS_TIMEOUT_MS).toBe(240_000);
    const raw = `<|User|>Hello<|Assistant|><think>Thinking step</think>\n<|Assistant|>Clean final answer.<|User|>`;
    const parsed = parseAegisThinkTags(raw);
    expect(parsed.thinking).toBe('Thinking step');
    expect(parsed.answer).not.toContain('<|User|>');
    expect(parsed.answer).not.toContain('<|Assistant|>');
    expect(parsed.answer).toContain('Clean final answer.');

    const unclosed = `Here is partial answer.<think>Still thinking in progress`;
    const parsedUnclosed = parseAegisThinkTags(unclosed);
    expect(parsedUnclosed.thinking).toBe('Still thinking in progress');
    expect(parsedUnclosed.answer).toBe('Here is partial answer.');
  });

  it('throws AegisUnreachableError on missing URL or network error', async () => {
    await expect(
      callAegisEngine({
        promptWithWorkspaceContext: 'Hello',
        endpointUrl: '',
      })
    ).rejects.toThrow(AegisUnreachableError);

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network error'));
    await expect(
      callAegisEngine({
        promptWithWorkspaceContext: 'Hello',
        endpointUrl: 'https://aegis.example.com/api',
      })
    ).rejects.toThrow(AEGIS_UNREACHABLE_MESSAGE);
  });

  it('sends correct JSON payload to endpoint and parses content', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '<think>Brainstorming</think>\n===FILE: src/App.tsx===\nexport default function App() { return <div>Aegis</div>; }\n===END_FILE===',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const res = await callAegisEngine({
      promptWithWorkspaceContext: 'Build App',
      endpointUrl: 'https://aegis.example.com/chat',
    });

    expect(res.thinking).toBe('Brainstorming');
    expect(res.answer).toContain('===FILE: src/App.tsx===');
    expect(res.answer).not.toContain('<think>');
  });

  it('verifies EXACTLY 6 Averia Studio Models are defined with Aegis default and Aurex Chat-only', () => {
    expect(AVERIA_STUDIO_MODELS).toHaveLength(6);
    const ids = AVERIA_STUDIO_MODELS.map(m => m.id);
    expect(ids).toEqual(['aegis', 'aurex', 'ignite', 'synthesis', 'intelligence', 'genesis']);

    const aegisDef = AVERIA_STUDIO_MODELS.find(m => m.id === 'aegis')!;
    expect(aegisDef.label).toBe('Aegis');
    expect(aegisDef.subtitle).toBe('Custom Averia model • Hinglish & Code');
    expect(aegisDef.subtitle).not.toContain('v1');
    expect(aegisDef.modes).toEqual(['chat', 'task']);

    const aurexDef = AVERIA_STUDIO_MODELS.find(m => m.id === 'aurex')!;
    expect(aurexDef.label).toBe('Aurex');
    expect(aurexDef.badge).toBe('Deep Reasoning • Math & Logic');
    expect(aurexDef.modes).toEqual(['chat']);

    expect(DEFAULT_ACTIVE_MODEL.id).toBe('aegis');
  });

  it('auto-continues when finish_reason is length up to max 3 continuations', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: 'length', message: { content: 'Part 1 ' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: 'stop', message: { content: 'Part 2' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const res = await callAegisEngine({
      messages: [{ role: 'user', content: 'Generate full app' }],
      endpointUrl: 'https://aegis.example.com/chat',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.answer).toBe('Part 1 Part 2');
  });
});

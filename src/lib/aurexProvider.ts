import {
  AEGIS_TIMEOUT_MS,
  parseAegisThinkTags,
  type AegisChatMessage,
  type AegisParsedReply,
} from '@/services/aegisProvider';

export const AUREX_TIMEOUT_MS = AEGIS_TIMEOUT_MS; // 240_000 ms (4 minutes)
export const AUREX_DEFAULT_MAX_TOKENS = 1024;
export const AUREX_MISSING_ENDPOINT_MESSAGE =
  'Aurex endpoint is not configured. Set VITE_AUREX_ENDPOINT in your environment to enable deep reasoning.';
export const AUREX_UNREACHABLE_MESSAGE =
  'Aurex is temporarily unreachable. Retry in a moment or switch to Aegis.';

export class AurexUnreachableError extends Error {
  constructor(message = AUREX_UNREACHABLE_MESSAGE) {
    super(message);
    this.name = 'AurexUnreachableError';
  }
}

export interface CallAurexOptions {
  messages: AegisChatMessage[];
  signal?: AbortSignal;
  timeoutMs?: number;
  endpointUrl?: string;
  maxTokens?: number;
  maxContinuations?: number;
}

export type AurexParsedReply = AegisParsedReply;

export const parseAurexThinkTags = parseAegisThinkTags;

/**
 * Isolated Aurex Deep Reasoning Engine client.
 * Reads `import.meta.env.VITE_AUREX_ENDPOINT`, reuses Aegis's CORS, error handling,
 * `max_tokens: 1024`, 240000ms timeout, and auto-continue on `finish_reason === 'length'`.
 */
export async function callAurexEngine(options: CallAurexOptions): Promise<{
  rawContent: string;
  thinking: string | null;
  answer: string;
}> {
  const {
    messages,
    signal,
    timeoutMs = AUREX_TIMEOUT_MS,
    endpointUrl = (import.meta.env.VITE_AUREX_ENDPOINT as string | undefined) || '',
    maxTokens = AUREX_DEFAULT_MAX_TOKENS,
    maxContinuations = 2,
  } = options;

  const targetUrl = endpointUrl.trim();
  if (!targetUrl) {
    throw new AurexUnreachableError(AUREX_MISSING_ENDPOINT_MESSAGE);
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };

  if (signal) {
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const conversationMessages: AegisChatMessage[] = [...messages];
    let combinedRawContent = '';
    let continuations = 0;

    while (true) {
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages: conversationMessages,
          max_tokens: maxTokens,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new AurexUnreachableError(AUREX_UNREACHABLE_MESSAGE);
      }

      const data = await response.json().catch(() => null);
      const choice = data?.choices?.[0];
      const content = choice?.message?.content;

      if (typeof content !== 'string' || !content.trim()) {
        if (combinedRawContent.trim()) break;
        throw new AurexUnreachableError(AUREX_UNREACHABLE_MESSAGE);
      }

      combinedRawContent += content;

      const finishReason = choice?.finish_reason;
      if (finishReason === 'length' && continuations < maxContinuations) {
        continuations++;
        conversationMessages.push({ role: 'assistant', content });
        conversationMessages.push({
          role: 'user',
          content: 'Continue exactly from where you stopped without repeating anything.',
        });
        continue;
      }

      break;
    }

    const parsed = parseAurexThinkTags(combinedRawContent);
    return {
      rawContent: combinedRawContent,
      thinking: parsed.thinking,
      answer: parsed.answer,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError' && !timedOut && signal?.aborted) {
      throw err;
    }
    if (err instanceof AurexUnreachableError) {
      throw err;
    }
    throw new AurexUnreachableError(AUREX_UNREACHABLE_MESSAGE);
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

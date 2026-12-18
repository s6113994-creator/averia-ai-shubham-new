export const AEGIS_TIMEOUT_MS = 180_000;
export const AEGIS_WAKING_STATUS = 'Aegis engine waking up...';
export const AEGIS_UNREACHABLE_MESSAGE =
  'Aegis is temporarily unreachable. Retry in a moment or switch to Genesis.';

export class AegisUnreachableError extends Error {
  constructor(message = AEGIS_UNREACHABLE_MESSAGE) {
    super(message);
    this.name = 'AegisUnreachableError';
  }
}

export interface AegisParsedReply {
  thinking: string | null;
  answer: string;
}

/**
 * Extracts `<think>...</think>` reasoning blocks and strips stray `<|User|>` / `<|Assistant|>`
 * tokens from Aegis responses so they render cleanly without cluttering the answer.
 */
export function parseAegisThinkTags(raw: string): AegisParsedReply {
  if (!raw) return { thinking: null, answer: '' };

  const stripControlTokens = (text: string) =>
    text.replace(/<\|(?:User|Assistant)\|>/gi, '').trim();

  const thinkSegments: string[] = [];
  let answer = raw.replace(/<think>([\s\S]*?)<\/think>/gi, (_match, inner: string) => {
    const trimmed = stripControlTokens(inner || '');
    if (trimmed) thinkSegments.push(trimmed);
    return '';
  });

  // Handle an unclosed <think> tag if the model output was cut off mid-thought
  const unclosedIdx = answer.search(/<think>/i);
  if (unclosedIdx !== -1) {
    const trailing = stripControlTokens(answer.slice(unclosedIdx).replace(/^<think>/i, ''));
    if (trailing) thinkSegments.push(trailing);
    answer = answer.slice(0, unclosedIdx);
  }

  return {
    thinking: thinkSegments.length > 0 ? thinkSegments.join('\n\n') : null,
    answer: stripControlTokens(answer),
  };
}

export interface AegisChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface CallAegisOptions {
  promptWithWorkspaceContext?: string;
  messages?: AegisChatMessage[];
  signal?: AbortSignal;
  timeoutMs?: number;
  endpointUrl?: string;
  maxContinuations?: number;
}

/**
 * Isolated Aegis engine client.
 * Reads `import.meta.env.VITE_AVERIA_AEGIS_URL`, bypasses all Gemini key logic,
 * sends an OpenAI-compatible chat payload, enforces a 180s timeout, and
 * auto-continues up to 3 times when `finish_reason === 'length'`.
 */
export async function callAegisEngine(options: CallAegisOptions): Promise<{
  rawContent: string;
  thinking: string | null;
  answer: string;
}> {
  const {
    promptWithWorkspaceContext = '',
    messages,
    signal,
    timeoutMs = AEGIS_TIMEOUT_MS,
    endpointUrl = (import.meta.env.VITE_AVERIA_AEGIS_URL as string | undefined) || '',
    maxContinuations = 3,
  } = options;

  const targetUrl = endpointUrl.trim();
  if (!targetUrl) {
    throw new AegisUnreachableError(AEGIS_UNREACHABLE_MESSAGE);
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
    const conversationMessages: AegisChatMessage[] =
      messages && messages.length > 0
        ? [...messages]
        : [{ role: 'user', content: promptWithWorkspaceContext }];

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
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new AegisUnreachableError(AEGIS_UNREACHABLE_MESSAGE);
      }

      const data = await response.json().catch(() => null);
      const choice = data?.choices?.[0];
      const content = choice?.message?.content;

      if (typeof content !== 'string' || !content.trim()) {
        if (combinedRawContent.trim()) break;
        throw new AegisUnreachableError(AEGIS_UNREACHABLE_MESSAGE);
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

    const parsed = parseAegisThinkTags(combinedRawContent);
    return {
      rawContent: combinedRawContent,
      thinking: parsed.thinking,
      answer: parsed.answer,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError' && !timedOut && signal?.aborted) {
      throw err;
    }
    if (err instanceof AegisUnreachableError) {
      throw err;
    }
    throw new AegisUnreachableError(AEGIS_UNREACHABLE_MESSAGE);
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

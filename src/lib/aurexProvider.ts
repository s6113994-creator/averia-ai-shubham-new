import {
  AEGIS_TIMEOUT_MS,
  filterErrorMessagesFromHistory,
  parseAegisThinkTags,
  readOpenAiStreamOrJson,
  resolveChatCompletionsUrl,
  type AegisChatMessage,
  type AegisParsedReply,
} from '@/services/aegisProvider';

export const AUREX_TIMEOUT_MS = AEGIS_TIMEOUT_MS; // 240_000 ms (4 minutes)
export const AUREX_MODEL_NAME = 'aurex-14b';
export const AUREX_IDENTITY_SYSTEM_PROMPT =
  'You are Aurex-14B by Averia AI, a deep reasoning, mathematics, and analytical intelligence engine. When showing code examples with UI icons, ALWAYS use `lucide-react` and avoid `react-icons` unless explicitly requested.';
export const AUREX_DEFAULT_MAX_TOKENS = 1024;
export const AUREX_WAKING_STATUS = 'Waking up Aurex-14B GPU (first start takes ~30–60s)…';
export const AUREX_MISSING_ENDPOINT_MESSAGE =
  'Aurex endpoint is not configured. Set VITE_AUREX_ENDPOINT in your environment to enable deep reasoning.';
export const AUREX_UNREACHABLE_MESSAGE =
  'Aurex-14B is temporarily unreachable. Retry in a moment or switch to Aegis.';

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
  model?: string;
  maxTokens?: number;
  maxContinuations?: number;
  enableThinking?: boolean;
  onColdStart?: (status: string) => void;
}

export type AurexParsedReply = AegisParsedReply;

export const parseAurexThinkTags = parseAegisThinkTags;

/**
 * Isolated Aurex-14B Deep Reasoning Engine client.
 * Routes through `/api/chat-proxy` (server-to-server proxy avoiding Modal CORS/303 issues),
 * keeps `enable_thinking: true`, injects model identity system prompt when missing,
 * supports AbortController, GPU cold-start notification, and auto-continue on `finish_reason === 'length'`.
 */
export async function callAurexEngine(options: CallAurexOptions): Promise<{
  rawContent: string;
  thinking: string | null;
  answer: string;
  model: string;
}> {
  const {
    messages,
    signal,
    timeoutMs = AUREX_TIMEOUT_MS,
    endpointUrl,
    model = AUREX_MODEL_NAME,
    maxTokens = AUREX_DEFAULT_MAX_TOKENS,
    maxContinuations = 2,
    enableThinking = true,
    onColdStart,
  } = options;

  if (endpointUrl !== undefined && !endpointUrl.trim()) {
    throw new AurexUnreachableError(AUREX_MISSING_ENDPOINT_MESSAGE);
  }
  const fetchTarget = endpointUrl ? resolveChatCompletionsUrl(endpointUrl) : '/api/chat-proxy';
  const useProxy = !endpointUrl;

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

  const wakeTimer = onColdStart
    ? setTimeout(() => {
        onColdStart(AUREX_WAKING_STATUS);
      }, 3000)
    : null;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const rawMessages: AegisChatMessage[] = filterErrorMessagesFromHistory([...messages]);
    const conversationMessages: AegisChatMessage[] = rawMessages.some(m => m.role === 'system')
      ? rawMessages
      : [{ role: 'system', content: AUREX_IDENTITY_SYSTEM_PROMPT }, ...rawMessages];
    let combinedRawContent = '';
    let continuations = 0;
    let activeModelName = model;

    while (true) {
      const payload: Record<string, unknown> = {
        model,
        messages: conversationMessages,
        max_tokens: maxTokens,
        stream: true,
        ...(enableThinking === false
          ? { chat_template_kwargs: { enable_thinking: false } }
          : enableThinking === true
            ? { chat_template_kwargs: { enable_thinking: true } }
            : {}),
      };

      // Retry once automatically (2s delay) on HTTP 504 / 502 or transient network errors
      let response: Response | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          response = await fetch(fetchTarget, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(useProxy ? { target: 'aurex', payload } : payload),
            signal: controller.signal,
          });
          if ((response.status === 504 || response.status === 502) && attempt === 0) {
            await new Promise(r => setTimeout(r, 2000));
            continue;
          }
          break;
        } catch (fetchErr: any) {
          if (fetchErr?.name === 'AbortError' || attempt === 1) throw fetchErr;
          await new Promise(r => setTimeout(r, 2000));
        }
      }

      if (wakeTimer) clearTimeout(wakeTimer);

      if (!response || !response.ok) {
        const status = response?.status;
        if (status === 404 || status === 429 || status === 503 || status === 504) {
          throw new AurexUnreachableError(`Aurex-14B HTTP ${status} — endpoint unavailable or timed out.`);
        }
        throw new AurexUnreachableError(AUREX_UNREACHABLE_MESSAGE);
      }

      const parsedChunk = await readOpenAiStreamOrJson(response, activeModelName);
      activeModelName = parsedChunk.model;
      console.log(`[Aurex] Active model: ${activeModelName}`);

      const content = parsedChunk.content;
      if (typeof content !== 'string' || !content.trim()) {
        if (combinedRawContent.trim()) break;
        throw new AurexUnreachableError(AUREX_UNREACHABLE_MESSAGE);
      }

      combinedRawContent += content;

      if (parsedChunk.finishReason === 'length' && continuations < maxContinuations) {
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
      model: activeModelName,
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
    if (wakeTimer) clearTimeout(wakeTimer);
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

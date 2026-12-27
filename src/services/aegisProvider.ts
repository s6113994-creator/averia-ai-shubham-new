export const AEGIS_TIMEOUT_MS = 240_000;
export const AEGIS_CODE_MAX_TOKENS = 8192;
export const AEGIS_MODEL_NAME = 'aegis-14b';
export const AEGIS_IDENTITY_SYSTEM_PROMPT =
  'You are Aegis-14B by Averia AI, an expert full-stack software engineer and coding assistant. STRICTLY React + TypeScript + Vite + Tailwind CSS. NEVER import from \'svelte\', \'svelte/store\', or \'vue\'. Use React Context / useState only. ALWAYS use `lucide-react` for UI icons and avoid `react-icons` unless explicitly requested.';
export const AEGIS_WAKING_STATUS = 'Waking up Aegis-14B GPU…';
export const AEGIS_UNREACHABLE_MESSAGE =
  'Aegis-14B is temporarily unreachable. Retry in a moment or switch to Genesis.';
export const AEGIS_MISSING_ENDPOINT_MESSAGE =
  'Aegis endpoint is not configured. Set VITE_AVERIA_AEGIS_URL in your environment.';
export const AEGIS_TASK_NO_ROUTE_RULE =
  'NEVER output JSON routes like app_builder or game_builder. NEVER output {"status":"queued"}.';

/**
 * Normalizes an OpenAI-compatible base URL into its `/v1/chat/completions` endpoint.
 * Zero hardcoded URLs — returns empty string if env var is unset.
 */
export function resolveChatCompletionsUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/\/v1\/chat\/completions$/i.test(trimmed)) return trimmed;
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  if (/\/v1$/i.test(trimmed)) return `${trimmed}/chat/completions`;
  return `${trimmed}/v1/chat/completions`;
}

/**
 * Extracts exported default & named symbol names from a generated TS/TSX/JS/JSX file
 * so subsequent files only import real, existing symbols (prevents missing export crashes).
 */
export function extractFileExportSymbols(code: string): {
  defaultExport: string | null;
  namedExports: string[];
} {
  if (!code) return { defaultExport: null, namedExports: [] };

  let defaultExport: string | null = null;
  const named = new Set<string>();

  const defaultFn = code.match(/export\s+default\s+(?:async\s+)?(?:function|class)\s+([A-Za-z0-9_$]+)/);
  const defaultId = code.match(/export\s+default\s+([A-Za-z0-9_$]+)\s*;?/);
  if (defaultFn?.[1]) defaultExport = defaultFn[1];
  else if (defaultId?.[1] && !/^(function|class|async|const|let|var|\{|\(|\[)$/.test(defaultId[1])) {
    defaultExport = defaultId[1];
  } else if (/export\s+default\b/.test(code)) {
    defaultExport = 'default';
  }

  for (const m of code.matchAll(/export\s+(?:async\s+)?(?:function|class|const|let|var|type|interface|enum)\s+([A-Za-z0-9_$]+)/g)) {
    if (m[1]) named.add(m[1]);
  }
  for (const m of code.matchAll(/export\s*\{([^}]+)\}/g)) {
    const inner = m[1] || '';
    for (const part of inner.split(',')) {
      const cleaned = part.trim().replace(/^type\s+/, '');
      if (!cleaned) continue;
      const asMatch = cleaned.match(/^([A-Za-z0-9_$]+)\s+as\s+([A-Za-z0-9_$]+)$/);
      const expName = asMatch ? asMatch[2] : cleaned;
      if (expName && expName !== 'default') named.add(expName);
    }
  }

  return {
    defaultExport,
    namedExports: Array.from(named),
  };
}

export type AegisMediaRoute =
  | 'video_generation'
  | 'image_generation'
  | 'audio_generation'
  | 'image_verification';

export interface AegisMediaRoutePayload {
  route: AegisMediaRoute;
  prompt: string;
  raw: Record<string, unknown>;
}

const VALID_MEDIA_ROUTES = new Set<string>([
  'video_generation',
  'image_generation',
  'audio_generation',
  'image_verification',
]);

/**
 * Detects and parses structured JSON media routing directives returned by Aegis in Chat Mode,
 * e.g. `{"route":"image_generation","prompt":"..."}`.
 */
export function parseAegisMediaRoute(raw: string): AegisMediaRoutePayload | null {
  if (!raw) return null;
  let candidate = raw.trim();
  const fenced = candidate.match(/^```(?:json)?\s*\n?([\s\S]*?)```$/i);
  if (fenced?.[1]) {
    candidate = fenced[1].trim();
  }
  if (!candidate.startsWith('{') || !candidate.endsWith('}')) {
    const inlineObj = candidate.match(/\{\s*"route"\s*:\s*"(?:video_generation|image_generation|audio_generation|image_verification)"[\s\S]*?\}/);
    if (!inlineObj) return null;
    candidate = inlineObj[0];
  }

  try {
    const parsed = JSON.parse(candidate);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const route = typeof parsed.route === 'string' ? parsed.route.trim() : '';
    if (!VALID_MEDIA_ROUTES.has(route)) return null;

    const promptCandidate =
      parsed.prompt ??
      parsed.query ??
      parsed.description ??
      parsed.title ??
      parsed.claim ??
      parsed.text ??
      '';
    return {
      route: route as AegisMediaRoute,
      prompt: typeof promptCandidate === 'string' ? promptCandidate.trim() : JSON.stringify(promptCandidate),
      raw: parsed as Record<string, unknown>,
    };
  } catch {
    return null;
  }
}

const NEXTJS_ONLY_FILE_RE = /(^|\/)(_app|_document)\.(tsx|jsx|ts|js)$|(^|\/)next\.config\.|prisma\/schema\.prisma$/i;

/**
 * Checks whether generated code contains ASCII directory tree characters or prose plans
 * instead of valid runnable React/TypeScript code.
 */
export function isAsciiTreeOrInvalidCode(code: string): boolean {
  if (!code || !code.trim()) return true;
  if (/[├└│]/.test(code)) return true;
  return false;
}

/**
 * Parses a JSON array of file paths returned by the Aegis-14B Task Mode Planner.
 * Does NOT artificially cap the number of files — keeps all valid client files needed for the app.
 * Filters out Next.js-only files (`_app.tsx`, `_document.tsx`, `next.config.*`, `prisma/schema.prisma`)
 * and ALWAYS guarantees `src/App.tsx` is included as the LAST file in the returned array.
 * Falls back cleanly to `['src/App.tsx']` if parsing fails.
 */
export function parseAegisFilePlan(raw: string): string[] {
  const fallback = ['src/App.tsx'];
  if (!raw) return fallback;

  let candidate = raw.trim();
  const fenced = candidate.match(/```(?:json)?\s*\n?([\s\S]*?)```/i);
  if (fenced?.[1]) {
    candidate = fenced[1].trim();
  }

  const arrayMatch = candidate.match(/\[[\s\S]*?\]/);
  if (!arrayMatch) return fallback;

  try {
    const parsed = JSON.parse(arrayMatch[0]);
    if (!Array.isArray(parsed)) return fallback;

    const cleaned = parsed
      .filter((item): item is string => typeof item === 'string')
      .map(p => p.trim().replace(/^['"`]+|['"`]+$/g, '').replace(/^\.\//, ''))
      .filter(
        p =>
          p.length > 0 &&
          p.length < 120 &&
          /\.(tsx|jsx|ts|js|css|html)$/i.test(p) &&
          !p.includes('..') &&
          !NEXTJS_ONLY_FILE_RE.test(p)
      );

    const unique = Array.from(new Set(cleaned)).filter(p => !/(^|\/)App\.(tsx|jsx)$/i.test(p));
    if (unique.length === 0 && !cleaned.some(p => /(^|\/)App\.(tsx|jsx)$/i.test(p))) {
      return fallback;
    }
    return [...unique, 'src/App.tsx'];
  } catch {
    return fallback;
  }
}

/**
 * Extracts code from a single fenced code block (or falls back to stripped raw output).
 */
export function extractSingleFencedCodeBlock(raw: string): string {
  if (!raw) return '';
  const match = raw.match(/```(?:tsx|jsx|ts|js|css|html)?[^\n]*\n([\s\S]*?)```/i);
  if (match?.[1]) {
    return match[1].trim();
  }
  return raw
    .replace(/^```(?:tsx|jsx|ts|js|css|html)?[^\n]*\n?/i, '')
    .replace(/```\s*$/i, '')
    .trim();
}

export class AegisUnreachableError extends Error {
  status?: number;
  constructor(message = AEGIS_UNREACHABLE_MESSAGE, status?: number) {
    super(message);
    this.name = 'AegisUnreachableError';
    this.status = status;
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

const ERROR_HISTORY_PATTERNS = /temporarily unreachable|Retry in a moment|switch to Genesis/i;

/**
 * Strips `<think>...</think>` reasoning blocks from past assistant messages
 * so the conversation history buffer stays compact and maximizes vLLM prefix cache hit rate.
 */
export function stripThinkBlocksFromText(text: string): string {
  if (!text) return '';
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<\|(?:User|Assistant)\|>/gi, '').trim();
}

/**
 * Strips poisoned assistant error messages and `<think>...</think>` blocks from
 * past assistant turns before sending `[system_prompt, ...history, latest_user_message]`.
 */
export function filterErrorMessagesFromHistory(messages: AegisChatMessage[]): AegisChatMessage[] {
  return (messages || [])
    .filter(m => {
      if (m.role === 'assistant' && ERROR_HISTORY_PATTERNS.test(m.content || '')) {
        return false;
      }
      return true;
    })
    .map(m => {
      if (m.role === 'assistant') {
        return { ...m, content: stripThinkBlocksFromText(m.content || '') };
      }
      return m;
    })
    .filter(m => m.content.trim().length > 0);
}

/**
 * Fire-and-forget pre-warm ping so Modal L4 GPU begins booting while the user is typing.
 */
export function prewarmModelEndpoint(target: 'aegis' | 'aurex'): void {
  if (typeof fetch === 'undefined') return;
  void fetch('/api/chat-proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, ping: true }),
  }).catch(() => {});
}

/**
 * Polls `GET /api/chat-proxy?target=aegis|aurex` every 4s (up to 180s) until Modal `/health`
 * returns 200 OK (`{ ok: true }`), reporting wake-up status instead of an error banner.
 */
export async function waitForModelReady(
  target: 'aegis' | 'aurex',
  options?: {
    signal?: AbortSignal;
    maxWaitMs?: number;
    intervalMs?: number;
    onStatus?: (msg: string) => void;
  }
): Promise<boolean> {
  if (typeof fetch === 'undefined') return true;
  const maxWaitMs = options?.maxWaitMs ?? 180_000;
  const intervalMs = options?.intervalMs ?? 4_000;
  const label = target === 'aurex' ? 'Aurex-14B' : 'Aegis-14B';
  const deadline = Date.now() + maxWaitMs;

  while (Date.now() < deadline) {
    if (options?.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      const resp = await fetch(`/api/chat-proxy?target=${target}`, {
        method: 'GET',
        signal: options?.signal,
      });
      if (resp.ok) {
        const json = await resp.json().catch(() => null) as { ok?: boolean; status?: number | string } | null;
        if (json?.ok === true || json?.status === 200) {
          return true;
        }
        // If endpoint env var is missing on server, fail fast instead of spinning 180s
        if (json?.status === 'missing_endpoint') {
          return false;
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
    }

    options?.onStatus?.(`Waking up ${label} GPU…`);
    await new Promise(resolve => setTimeout(resolve, intervalMs));
  }

  return false;
}

/**
 * Reads an OpenAI-compatible response whether it arrives as SSE (`text/event-stream`)
 * or standard JSON (`application/json`). Accumulates `reasoning_content` (inside `<think>`)
 * and `content`, capturing `finish_reason` and `model`.
 */
export async function readOpenAiStreamOrJson(
  response: Response,
  fallbackModel: string,
  onDelta?: (delta: { content?: string; reasoning?: string }) => void
): Promise<{ content: string; finishReason: string | null; model: string }> {
  const contentType = response.headers.get('Content-Type') || '';
  if (contentType.includes('text/event-stream') && response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    let reasoning = '';
    let finishReason: string | null = null;
    let model = fallbackModel;

    const processLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith(':') || !trimmed.startsWith('data:')) return;
      const dataStr = trimmed.slice(5).trim();
      if (dataStr === '[DONE]') return;
      let parsed: any;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        return;
      }
      if (parsed?.averia_proxy_error) {
        const status = typeof parsed.status === 'number' ? parsed.status : 502;
        const msg =
          status === 504
            ? `Aegis-14B HTTP 504 — gateway timed out.`
            : typeof parsed.error === 'string' && parsed.error.trim()
              ? `Aegis-14B HTTP ${status} — ${parsed.error.slice(0, 200)}`
              : AEGIS_UNREACHABLE_MESSAGE;
        throw new AegisUnreachableError(msg, status);
      }
      if (typeof parsed?.model === 'string' && parsed.model.trim()) {
        model = parsed.model.trim();
      }
      const choice = parsed?.choices?.[0];
      const delta = choice?.delta;
      if (typeof delta?.reasoning_content === 'string') {
        reasoning += delta.reasoning_content;
        onDelta?.({ reasoning: delta.reasoning_content });
      }
      if (typeof delta?.content === 'string') {
        content += delta.content;
        onDelta?.({ content: delta.content });
      } else if (typeof choice?.message?.content === 'string') {
        content += choice.message.content;
        onDelta?.({ content: choice.message.content });
      }
      if (choice?.finish_reason) {
        finishReason = String(choice.finish_reason);
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        processLine(line);
      }
    }
    if (buffer.trim()) {
      processLine(buffer);
    }

    const combined = reasoning.trim()
      ? `<think>\n${reasoning.trim()}\n</think>\n\n${content}`
      : content;
    return { content: combined, finishReason, model };
  }

  const data = await response.json().catch(() => null);
  const choice = data?.choices?.[0];
  const content = typeof choice?.message?.content === 'string' ? choice.message.content : '';
  const model = typeof data?.model === 'string' && data.model.trim() ? data.model.trim() : fallbackModel;
  const finishReason = choice?.finish_reason ? String(choice.finish_reason) : null;
  return { content, finishReason, model };
}

export interface AegisChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CallAegisOptions {
  promptWithWorkspaceContext?: string;
  messages?: AegisChatMessage[];
  signal?: AbortSignal;
  timeoutMs?: number;
  endpointUrl?: string;
  model?: string;
  maxContinuations?: number;
  maxTokens?: number;
  enableThinking?: boolean;
  onColdStart?: (status: string) => void;
  onDelta?: (delta: { content?: string; reasoning?: string }) => void;
}

/**
 * Isolated Aegis-14B engine client.
 * Routes through `/api/chat-proxy` (SSE streaming server-to-server proxy avoiding Modal CORS/303 & 504 issues),
 * honors explicit `enableThinking` flags (strictly false on continuations), supports AbortController,
 * disables blind retries on 504/timeout so Modal queues never pile up, and returns `finishReason`.
 */
export async function callAegisEngine(options: CallAegisOptions): Promise<{
  rawContent: string;
  thinking: string | null;
  answer: string;
  model: string;
  finishReason: string | null;
}> {
  const {
    promptWithWorkspaceContext = '',
    messages,
    signal,
    timeoutMs = AEGIS_TIMEOUT_MS,
    endpointUrl,
    model = AEGIS_MODEL_NAME,
    maxContinuations = 3,
    maxTokens,
    enableThinking = true,
    onColdStart,
    onDelta,
  } = options;

  // If caller explicitly passed an empty string in a test, treat as missing configuration
  if (endpointUrl !== undefined && !endpointUrl.trim()) {
    throw new AegisUnreachableError(AEGIS_MISSING_ENDPOINT_MESSAGE);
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
        onColdStart(AEGIS_WAKING_STATUS);
      }, 3000)
    : null;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const rawMessages: AegisChatMessage[] = filterErrorMessagesFromHistory(
      messages && messages.length > 0
        ? [...messages]
        : [{ role: 'user', content: promptWithWorkspaceContext }]
    );
    const conversationMessages: AegisChatMessage[] = rawMessages.some(m => m.role === 'system')
      ? rawMessages
      : [{ role: 'system', content: AEGIS_IDENTITY_SYSTEM_PROMPT }, ...rawMessages];

    let combinedRawContent = '';
    let continuations = 0;
    let activeModelName = model;
    let lastFinishReason: string | null = null;
    let currentEnableThinking = enableThinking;

    while (true) {
      const payload: Record<string, unknown> = {
        model,
        messages: conversationMessages,
        stream: true,
        ...(typeof maxTokens === 'number' && maxTokens > 0 ? { max_tokens: maxTokens } : {}),
        ...(currentEnableThinking === false
          ? { chat_template_kwargs: { enable_thinking: false } }
          : currentEnableThinking === true
            ? { chat_template_kwargs: { enable_thinking: true } }
            : {}),
      };

      // NO blind automatic retries on 504 or timeout/AbortError so Modal queues never pile up.
      // Allow max 1 retry only for transient 502 / pre-timeout connection failures.
      let response: Response | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        try {
          response = await fetch(fetchTarget, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'text/event-stream, application/json',
            },
            body: JSON.stringify(useProxy ? { target: 'aegis', payload } : payload),
            signal: controller.signal,
          });
          // Never blindly retry 504 Gateway Timeout
          if (response.status === 504 || response.status !== 502 || attempt === 1) {
            break;
          }
          await new Promise(r => setTimeout(r, 1500));
        } catch (fetchErr: any) {
          if (fetchErr?.name === 'AbortError' || timedOut || controller.signal.aborted) {
            throw fetchErr;
          }
          if (attempt === 1) throw fetchErr;
          await new Promise(r => setTimeout(r, 1500));
        }
      }

      if (wakeTimer) clearTimeout(wakeTimer);

      if (!response || !response.ok) {
        const status = response?.status;
        if (status === 404 || status === 429 || status === 503 || status === 504) {
          throw new AegisUnreachableError(`Aegis-14B HTTP ${status} — endpoint unavailable or timed out.`, status);
        }
        throw new AegisUnreachableError(AEGIS_UNREACHABLE_MESSAGE, status);
      }

      const parsedChunk = await readOpenAiStreamOrJson(response, activeModelName, onDelta);
      activeModelName = parsedChunk.model;
      lastFinishReason = parsedChunk.finishReason;
      console.log(`[Aegis] Active model: ${activeModelName}`);

      const content = parsedChunk.content;
      if (typeof content !== 'string' || !content.trim()) {
        if (combinedRawContent.trim()) break;
        throw new AegisUnreachableError(AEGIS_UNREACHABLE_MESSAGE);
      }

      combinedRawContent += content;

      if (parsedChunk.finishReason === 'length' && continuations < maxContinuations) {
        continuations++;
        // Auto-continue / resume MUST keep thinking OFF so tokens go purely to remaining output
        currentEnableThinking = false;
        conversationMessages.push({ role: 'assistant', content });
        conversationMessages.push({
          role: 'user',
          content: 'Continue EXACTLY from the very last character above. Do NOT repeat previous lines. Output only the remaining content until complete.',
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
      model: activeModelName,
      finishReason: lastFinishReason,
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
    if (wakeTimer) clearTimeout(wakeTimer);
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

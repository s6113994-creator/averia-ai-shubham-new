export const AEGIS_TIMEOUT_MS = 240_000;
export const AEGIS_WAKING_STATUS = 'Aegis engine waking up...';
export const AEGIS_UNREACHABLE_MESSAGE =
  'Aegis is temporarily unreachable. Retry in a moment or switch to Genesis.';
export const AEGIS_TASK_NO_ROUTE_RULE =
  'NEVER output JSON routes like app_builder or game_builder. NEVER output {"status":"queued"}.';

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
 * Parses a JSON array of 12-15 modular file paths returned by the Aegis Task Mode Planner.
 * Filters out Next.js-only files (`_app.tsx`, `_document.tsx`, `next.config.*`, `prisma/schema.prisma`)
 * and ALWAYS guarantees `src/App.tsx` is included as the LAST file in the returned array.
 * Falls back cleanly to `['src/App.tsx']` if parsing fails.
 */
export function parseAegisFilePlan(raw: string, maxFiles = 15): string[] {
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
    const capped = unique.slice(0, Math.max(1, maxFiles - 1));
    if (capped.length === 0 && !cleaned.some(p => /(^|\/)App\.(tsx|jsx)$/i.test(p))) {
      return fallback;
    }
    return [...capped, 'src/App.tsx'];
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
  maxTokens?: number;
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
    maxTokens,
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
          ...(typeof maxTokens === 'number' && maxTokens > 0 ? { max_tokens: maxTokens } : {}),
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

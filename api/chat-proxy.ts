export const config = {
  runtime: 'edge',
};

export const maxDuration = 300;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function resolveBaseUrl(rawUrl: string): string {
  return (rawUrl || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/v1\/chat\/completions$/i, '')
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/v1$/i, '');
}

function resolveCompletionsUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/\/v1\/chat\/completions$/i.test(trimmed)) return trimmed;
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  if (/\/v1$/i.test(trimmed)) return `${trimmed}/chat/completions`;
  return `${trimmed}/v1/chat/completions`;
}

/**
 * NOTE (Modal Budget-Friendly Cold-Start — Starter Tier):
 * Strictly keep `min_containers=0` (scale-to-zero, $0 idle cost).
 * Use `scaledown_window=300` (5 min warm session), `--enforce-eager` (skip torch.compile),
 * `enable_memory_snapshot=True` (GPU Memory Snapshots if supported), and `--enable-prefix-caching`.
 *
 * This proxy forces `stream: true` on upstream Modal `/v1/chat/completions` calls and
 * immediately pipes SSE chunks back to the client via `ReadableStream` so the first byte
 * arrives right away and Vercel never triggers a ~25s HTTP 504 Gateway Timeout.
 */
export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  // Lightweight pre-warm health ping (GET /api/chat-proxy?target=aegis|aurex)
  if (req.method === 'GET') {
    const reqUrl = new URL(req.url);
    const pingTarget = reqUrl.searchParams.get('target') === 'aurex' ? 'aurex' : 'aegis';
    const rawEnv =
      pingTarget === 'aegis'
        ? (typeof process !== 'undefined' ? process.env?.VITE_AVERIA_AEGIS_URL : '') || ''
        : (typeof process !== 'undefined' ? process.env?.VITE_AUREX_ENDPOINT : '') || '';
    const baseUrl = resolveBaseUrl(rawEnv);
    if (!baseUrl) {
      return new Response(JSON.stringify({ ok: false, status: 'missing_endpoint' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const resp = await fetch(`${baseUrl}/health`, {
        method: 'GET',
        redirect: 'follow',
        signal: ctrl.signal,
      });
      return new Response(
        JSON.stringify({ ok: resp.ok, target: pingTarget, status: resp.ok ? resp.status : 'warming' }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    } catch {
      return new Response(JSON.stringify({ ok: false, target: pingTarget, status: 'warming' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    } finally {
      clearTimeout(timer);
    }
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = (await req.json().catch(() => null)) as {
      target?: 'aegis' | 'aurex';
      ping?: boolean;
      payload?: Record<string, unknown>;
    } | null;

    const target = body?.target;
    const payload = body?.payload;

    // POST { target, ping: true } lightweight wake-up ping
    if (body?.ping && (target === 'aegis' || target === 'aurex')) {
      const rawEnv =
        target === 'aegis'
          ? (typeof process !== 'undefined' ? process.env?.VITE_AVERIA_AEGIS_URL : '') || ''
          : (typeof process !== 'undefined' ? process.env?.VITE_AUREX_ENDPOINT : '') || '';
      const baseUrl = resolveBaseUrl(rawEnv);
      if (!baseUrl) {
        return new Response(JSON.stringify({ ok: false, status: 'missing_endpoint' }), {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const resp = await fetch(`${baseUrl}/health`, {
          method: 'GET',
          redirect: 'follow',
          signal: ctrl.signal,
        });
        return new Response(
          JSON.stringify({ ok: resp.ok, target, status: resp.ok ? resp.status : 'warming' }),
          {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      } catch {
        return new Response(JSON.stringify({ ok: false, target, status: 'warming' }), {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      } finally {
        clearTimeout(timer);
      }
    }

    if ((target !== 'aegis' && target !== 'aurex') || !payload || typeof payload !== 'object') {
      return new Response(
        JSON.stringify({ error: 'Invalid request body. Expected { target: "aegis" | "aurex", payload }.' }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const envUrl =
      target === 'aegis'
        ? (typeof process !== 'undefined' ? process.env?.VITE_AVERIA_AEGIS_URL : '') || ''
        : (typeof process !== 'undefined' ? process.env?.VITE_AUREX_ENDPOINT : '') || '';

    const upstreamUrl = resolveCompletionsUrl(envUrl);
    if (!upstreamUrl) {
      return new Response(
        JSON.stringify({
          error:
            target === 'aegis'
              ? 'VITE_AVERIA_AEGIS_URL is not configured on the server.'
              : 'VITE_AUREX_ENDPOINT is not configured on the server.',
        }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // Force streaming upstream so first byte arrives quickly and avoids Vercel ~25s-60s 504 timeout
    const hasExplicitMaxTokens =
      typeof payload.max_tokens === 'number' && Number.isFinite(payload.max_tokens) && payload.max_tokens > 0;
    const streamingPayload: Record<string, unknown> = {
      ...payload,
      stream: true,
      ...(target === 'aegis' && !hasExplicitMaxTokens ? { max_tokens: 8192 } : {}),
    };

    const encoder = new TextEncoder();
    const clientAbort = req.signal;

    // Return SSE stream immediately (TTFB < 100ms) with heartbeat comments so Vercel never
    // triggers a 25s-60s gateway timeout while Modal wakes up or prefills a large prompt.
    const sseStream = new ReadableStream({
      async start(controller) {
        let closed = false;
        let upstreamReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
        let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

        const safeEnqueue = (chunk: string | Uint8Array) => {
          if (closed) return;
          try {
            controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
          } catch {
            closed = true;
          }
        };

        const cleanup = () => {
          if (heartbeatTimer) {
            clearInterval(heartbeatTimer);
            heartbeatTimer = null;
          }
        };

        const safeClose = () => {
          cleanup();
          if (closed) return;
          closed = true;
          try {
            controller.close();
          } catch {}
        };

        const onClientAbort = () => {
          cleanup();
          if (upstreamReader) {
            void upstreamReader.cancel().catch(() => {});
          }
          safeClose();
        };

        if (clientAbort) {
          if (clientAbort.aborted) {
            safeClose();
            return;
          }
          clientAbort.addEventListener('abort', onClientAbort, { once: true });
        }

        // Send immediate SSE comment to flush headers and prevent gateway TTFB timeout
        safeEnqueue(': connected\n\n');
        heartbeatTimer = setInterval(() => {
          safeEnqueue(': keep-alive\n\n');
        }, 10_000);

        try {
          const upstreamResp = await fetch(upstreamUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'text/event-stream, application/json',
            },
            redirect: 'follow',
            body: JSON.stringify(streamingPayload),
            signal: clientAbort,
          });

          if (!upstreamResp.ok) {
            const errText = await upstreamResp.text().catch(() => '');
            safeEnqueue(
              `data: ${JSON.stringify({
                averia_proxy_error: true,
                status: upstreamResp.status,
                error: errText || `Upstream HTTP ${upstreamResp.status}`,
              })}\n\n`
            );
            safeEnqueue('data: [DONE]\n\n');
            safeClose();
            return;
          }

          const contentType = upstreamResp.headers.get('Content-Type') || '';
          if (contentType.includes('text/event-stream') && upstreamResp.body) {
            // Stop heartbeat once upstream stream starts sending data
            cleanup();
            upstreamReader = upstreamResp.body.getReader();
            while (!closed) {
              const { done, value } = await upstreamReader.read();
              if (done) break;
              safeEnqueue(value);
            }
            safeClose();
            return;
          }

          // Upstream returned non-streaming JSON despite stream:true -> wrap as single SSE chunk
          cleanup();
          const responseText = await upstreamResp.text();
          try {
            const parsed = JSON.parse(responseText);
            const choice = parsed?.choices?.[0];
            const content = typeof choice?.message?.content === 'string' ? choice.message.content : '';
            const reasoning = typeof choice?.message?.reasoning_content === 'string' ? choice.message.reasoning_content : '';
            const finishReason = choice?.finish_reason ?? 'stop';
            const chunk = {
              model: parsed?.model,
              choices: [
                {
                  index: 0,
                  delta: {
                    ...(reasoning ? { reasoning_content: reasoning } : {}),
                    content,
                  },
                  finish_reason: finishReason,
                },
              ],
            };
            safeEnqueue(`data: ${JSON.stringify(chunk)}\n\n`);
          } catch {
            safeEnqueue(
              `data: ${JSON.stringify({
                averia_proxy_error: true,
                status: 502,
                error: responseText || 'Invalid upstream JSON response',
              })}\n\n`
            );
          }
          safeEnqueue('data: [DONE]\n\n');
          safeClose();
        } catch (err: any) {
          if (err?.name !== 'AbortError') {
            safeEnqueue(
              `data: ${JSON.stringify({
                averia_proxy_error: true,
                status: 502,
                error: err?.message || 'Chat proxy upstream stream failed',
              })}\n\n`
            );
            safeEnqueue('data: [DONE]\n\n');
          }
          safeClose();
        } finally {
          cleanup();
          if (clientAbort) {
            clientAbort.removeEventListener('abort', onClientAbort);
          }
        }
      },
    });

    return new Response(sseStream, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Chat proxy request failed' }),
      {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
}

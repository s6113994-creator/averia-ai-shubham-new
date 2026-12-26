export const config = {
  runtime: 'edge',
};

export const maxDuration = 300;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function resolveCompletionsUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/\/v1\/chat\/completions$/i.test(trimmed)) return trimmed;
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  if (/\/v1$/i.test(trimmed)) return `${trimmed}/chat/completions`;
  return `${trimmed}/v1/chat/completions`;
}

/**
 * NOTE (Modal Cold-Start Prevention):
 * In your Modal Python deployment script, set `min_containers=1` (for zero cold start)
 * or `scaledown_window=300` so the GPU container stays warm between requests and
 * eliminates first-request wake-up latency.
 *
 * This proxy forces `stream: true` on upstream Modal `/v1/chat/completions` calls and
 * immediately pipes SSE chunks back to the client via `ReadableStream` so the first byte
 * arrives right away and Vercel never triggers a ~25s HTTP 504 Gateway Timeout.
 */
export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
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
      payload?: Record<string, unknown>;
    } | null;

    const target = body?.target;
    const payload = body?.payload;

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

    // Force streaming upstream so first byte arrives quickly and avoids Vercel ~25s 504 timeout
    const streamingPayload = {
      ...payload,
      stream: true,
    };

    const upstreamResp = await fetch(upstreamUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
      },
      redirect: 'follow',
      body: JSON.stringify(streamingPayload),
    });

    if (!upstreamResp.ok) {
      const errText = await upstreamResp.text().catch(() => '');
      return new Response(errText || JSON.stringify({ error: `Upstream HTTP ${upstreamResp.status}` }), {
        status: upstreamResp.status,
        headers: {
          ...corsHeaders,
          'Content-Type': upstreamResp.headers.get('Content-Type') || 'application/json',
        },
      });
    }

    const contentType = upstreamResp.headers.get('Content-Type') || '';
    if (contentType.includes('text/event-stream') && upstreamResp.body) {
      // Pipe SSE stream directly to the client with zero buffering
      const reader = upstreamResp.body.getReader();
      const stream = new ReadableStream({
        async start(controller) {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              controller.enqueue(value);
            }
          } catch (streamErr) {
            controller.error(streamErr);
          } finally {
            controller.close();
          }
        },
        cancel() {
          void reader.cancel();
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        },
      });
    }

    // Non-streaming JSON fallback pass-through
    const responseText = await upstreamResp.text();
    return new Response(responseText, {
      status: upstreamResp.status,
      headers: {
        ...corsHeaders,
        'Content-Type': contentType || 'application/json',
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

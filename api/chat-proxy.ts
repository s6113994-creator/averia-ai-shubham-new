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
    try {
      const resp = await fetch(`${baseUrl}/health`, { method: 'GET', redirect: 'follow' });
      return new Response(JSON.stringify({ ok: resp.ok, target: pingTarget, status: resp.status }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    } catch {
      return new Response(JSON.stringify({ ok: false, target: pingTarget, status: 'waking' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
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
      try {
        const resp = await fetch(`${baseUrl}/health`, { method: 'GET', redirect: 'follow' });
        return new Response(JSON.stringify({ ok: resp.ok, target, status: resp.status }), {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      } catch {
        return new Response(JSON.stringify({ ok: false, target, status: 'waking' }), {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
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

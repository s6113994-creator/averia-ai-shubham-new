export const config = {
  runtime: 'edge',
};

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
    const body = await req.json().catch(() => null) as {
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

    const upstreamResp = await fetch(upstreamUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      redirect: 'follow',
      body: JSON.stringify(payload),
    });

    const responseText = await upstreamResp.text();
    return new Response(responseText, {
      status: upstreamResp.status,
      headers: {
        ...corsHeaders,
        'Content-Type': upstreamResp.headers.get('Content-Type') || 'application/json',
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

export const config = {
  runtime: 'edge',
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signLiveKitToken(opts: {
  apiKey: string;
  apiSecret: string;
  roomName: string;
  participantIdentity: string;
  participantName?: string;
  ttlSeconds?: number;
}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const ttl = opts.ttlSeconds ?? 3600;
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    iss: opts.apiKey,
    sub: opts.participantIdentity,
    name: opts.participantName || opts.participantIdentity,
    nbf: now - 10,
    exp: now + ttl,
    video: {
      roomJoin: true,
      room: opts.roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    },
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(opts.apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuffer = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingInput));
  const encodedSig = base64UrlEncode(new Uint8Array(sigBuffer));

  return `${signingInput}.${encodedSig}`;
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
    const apiKey = (typeof process !== 'undefined' ? process.env?.LIVEKIT_API_KEY : '') || '';
    const apiSecret = (typeof process !== 'undefined' ? process.env?.LIVEKIT_API_SECRET : '') || '';
    const livekitUrl =
      (typeof process !== 'undefined' ? process.env?.VITE_LIVEKIT_URL || process.env?.LIVEKIT_URL : '') || '';

    if (!apiKey || !apiSecret) {
      return new Response(
        JSON.stringify({ error: 'LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be set in server environment variables.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const body = await req.json();
    const roomName = String(body?.roomName || '').trim();
    const participantIdentity = String(body?.participantIdentity || '').trim();
    const participantName = String(body?.participantName || participantIdentity).trim();

    if (!roomName || !participantIdentity) {
      return new Response(
        JSON.stringify({ error: 'roomName and participantIdentity are required.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const token = await signLiveKitToken({
      apiKey,
      apiSecret,
      roomName,
      participantIdentity,
      participantName,
    });

    return new Response(JSON.stringify({ token, url: livekitUrl || undefined }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Failed to generate LiveKit token' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}

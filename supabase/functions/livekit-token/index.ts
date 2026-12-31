import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { AccessToken } from 'npm:livekit-server-sdk';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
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
    const apiKey = Deno.env.get('LIVEKIT_API_KEY')?.trim() || '';
    const apiSecret = Deno.env.get('LIVEKIT_API_SECRET')?.trim() || '';
    const livekitUrl = (Deno.env.get('VITE_LIVEKIT_URL') || Deno.env.get('LIVEKIT_URL') || '').trim();

    if (!apiKey || !apiSecret) {
      return new Response(
        JSON.stringify({ error: 'LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be set in Supabase secrets.' }),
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

    const at = new AccessToken(apiKey, apiSecret, {
      identity: participantIdentity,
      name: participantName,
    });
    at.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
    });
    const token = await at.toJwt();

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
});

import { AccessToken } from 'livekit-server-sdk';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function setCors(res: any) {
  Object.entries(corsHeaders).forEach(([k, v]) => {
    res.setHeader?.(k, v);
  });
}

export default async function handler(req: any, res: any) {
  setCors(res);

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const apiKey = process.env.LIVEKIT_API_KEY?.trim() || '';
    const apiSecret = process.env.LIVEKIT_API_SECRET?.trim() || '';
    const livekitUrl = (process.env.VITE_LIVEKIT_URL || process.env.LIVEKIT_URL || '').trim();

    if (!apiKey || !apiSecret) {
      res.status(500).json({
        error: 'LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be set in server environment variables.',
      });
      return;
    }

    const rawBody = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const roomName = String(rawBody?.roomName || '').trim();
    const participantIdentity = String(rawBody?.participantIdentity || '').trim();
    const participantName = String(rawBody?.participantName || participantIdentity).trim();

    if (!roomName || !participantIdentity) {
      res.status(400).json({ error: 'roomName and participantIdentity are required.' });
      return;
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

    res.status(200).json({ token, url: livekitUrl || undefined });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to generate LiveKit token' });
  }
}

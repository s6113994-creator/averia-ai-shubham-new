import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface FirebaseServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const cleaned = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getGoogleAccessToken(sa: FirebaseServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: tokenUri,
      iat: now,
      exp: now + 3600,
    })
  );

  const unsignedJwt = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(unsignedJwt)
  );
  const signedJwt = `${unsignedJwt}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenRes = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: signedJwt,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`FCM OAuth token exchange failed (${tokenRes.status}): ${errText}`);
  }

  const tokenData = await tokenRes.json();
  return tokenData.access_token;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const saRaw = Deno.env.get('FIREBASE_SERVICE_ACCOUNT');
    if (!saRaw) {
      return new Response(
        JSON.stringify({ error: 'FIREBASE_SERVICE_ACCOUNT secret is not configured' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const sa: FirebaseServiceAccount = JSON.parse(saRaw);
    const body = await req.json();

    // Supports both Supabase Database Webhook payloads and direct RPC/HTTP invocation
    const record = body?.record ?? body;
    const calleeId: string | undefined = record?.callee_id;
    const callerId: string | undefined = record?.caller_id;
    const callType: string = record?.call_type === 'video' ? 'video' : 'audio';
    const sessionId: string = record?.id ?? record?.session_id ?? '';
    const threadId: string = record?.thread_id ?? '';
    const status: string = record?.status ?? 'ringing';
    const isGroup: boolean = Boolean(record?.is_group);
    const groupName: string = typeof record?.group_name === 'string' ? record.group_name : '';

    if (!calleeId || status !== 'ringing') {
      return new Response(
        JSON.stringify({ ok: true, skipped: true, reason: 'No ringing callee_id in payload' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(supabaseUrl, serviceRoleKey);

    // Fetch callee FCM token + caller display name in parallel
    const [{ data: calleeProfile }, { data: callerProfile }] = await Promise.all([
      admin
        .from('profiles')
        .select('push_subscription')
        .eq('user_id', calleeId)
        .maybeSingle(),
      callerId
        ? admin
            .from('profiles')
            .select('display_name, full_name, username, averia_id, avatar_url')
            .eq('user_id', callerId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const pushSub = calleeProfile?.push_subscription as { token?: string; platform?: string } | null;
    const fcmToken = pushSub?.token;

    if (!fcmToken) {
      return new Response(
        JSON.stringify({ ok: true, skipped: true, reason: 'Callee has no registered FCM token' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const callerName =
      callerProfile?.display_name ||
      callerProfile?.full_name ||
      (callerProfile?.username ? `@${callerProfile.username}` : 'Averia Caller');
    const displayCallerName = groupName ? `${callerName} · ${groupName}` : callerName;

    const accessToken = await getGoogleAccessToken(sa);
    const fcmEndpoint = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;

    const fcmPayload = {
      message: {
        token: fcmToken,
        // Data-only high-priority payload ensures AveriaCallMessagingService.onMessageReceived()
        // always runs on Android (app closed, background, or locked) to show the custom
        // Accept / Decline call notification with fullScreenIntent.
        data: {
          type: 'incoming_call',
          session_id: String(sessionId),
          thread_id: String(threadId),
          caller_id: String(callerId ?? ''),
          caller_name: String(displayCallerName),
          caller_averia_id: String(callerProfile?.averia_id ?? ''),
          call_type: callType,
          is_group: String(isGroup),
          group_name: String(groupName),
          full_screen: 'true',
          action_url: '/chat',
        },
        android: {
          priority: 'high',
          ttl: '45s',
          direct_boot_ok: true,
        },
      },
    };

    const fcmRes = await fetch(fcmEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(fcmPayload),
    });

    const fcmJson = await fcmRes.json().catch(() => ({}));
    if (!fcmRes.ok) {
      return new Response(
        JSON.stringify({ ok: false, status: fcmRes.status, fcm: fcmJson }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ ok: true, fcm: fcmJson }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return new Response(
      JSON.stringify({ ok: false, error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});

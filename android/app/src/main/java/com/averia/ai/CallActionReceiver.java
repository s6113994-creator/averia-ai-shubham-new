package com.averia.ai;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Handles native incoming call notification actions:
 * - ACTION_DECLINE: cancels notification, stops ringtone/vibration, and updates call_sessions in Supabase.
 * - ACTION_SILENCE: silences ringtone/vibration ONLY without ending or dismissing the call.
 */
public class CallActionReceiver extends BroadcastReceiver {

    public static final String ACTION_DECLINE = "com.averia.ai.ACTION_CALL_DECLINE";
    public static final String ACTION_SILENCE = "com.averia.ai.ACTION_CALL_SILENCE";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();

        if (ACTION_SILENCE.equals(action)) {
            AveriaCallMessagingService.stopRingtoneAndVibration();
            return;
        }

        if (ACTION_DECLINE.equals(action)) {
            String sessionId = intent.getStringExtra("session_id");
            AveriaCallMessagingService.cancelCallNotification(context);

            // Notify active WebView if running
            Intent notifyIntent = new Intent(context, MainActivity.class);
            notifyIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            notifyIntent.putExtra("call_action", "decline");
            notifyIntent.putExtra("session_id", sessionId);

            // Update call_sessions.status = 'declined' in background thread
            if (sessionId != null && !sessionId.isEmpty()) {
                final PendingResult pendingResult = goAsync();
                new Thread(() -> {
                    try {
                        updateCallSessionDeclined(context, sessionId);
                    } finally {
                        pendingResult.finish();
                    }
                }).start();
            }
        }
    }

    private void updateCallSessionDeclined(Context context, String sessionId) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE);
            String supabaseUrl = prefs.getString("supabase_url", "");
            String supabaseAnonKey = prefs.getString("supabase_anon_key", "");
            String accessToken = prefs.getString("supabase_access_token", "");

            if (supabaseUrl.isEmpty() || supabaseAnonKey.isEmpty()) return;

            String endpoint = supabaseUrl.replaceAll("/+$", "") + "/rest/v1/call_sessions?id=eq." + sessionId;
            HttpURLConnection conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("PATCH");
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("apikey", supabaseAnonKey);
            conn.setRequestProperty("Authorization", "Bearer " + (accessToken.isEmpty() ? supabaseAnonKey : accessToken));
            conn.setRequestProperty("Prefer", "return=minimal");
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);
            conn.setDoOutput(true);

            String payload = "{\"status\":\"declined\",\"ended_at\":\"" + java.time.Instant.now().toString() + "\"}";
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload.getBytes(StandardCharsets.UTF_8));
            }
            conn.getResponseCode();
            conn.disconnect();
        } catch (Exception ignored) {
            // Gracefully ignore network errors on background decline
        }
    }
}

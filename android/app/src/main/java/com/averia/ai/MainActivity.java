package com.averia.ai;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    public static final String INCOMING_CALL_CHANNEL_ID = "incoming_calls";
    public static final String PREFS_NAME = "averia_prefs";
    private static final int REQUEST_CALL_PERMISSIONS = 1042;
    private static final String KEY_BATTERY_PROMPTED = "battery_opt_prompted";

    private JSONObject pendingCallActionJson = null;
    private AudioManager audioManager = null;
    private AudioFocusRequest audioFocusRequest = null;
    private MediaProjectionManager mediaProjectionManager = null;
    private MediaProjection mediaProjection = null;
    private ActivityResultLauncher<Intent> screenCaptureLauncher = null;
    private final AudioManager.OnAudioFocusChangeListener audioFocusChangeListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT || focusChange == AudioManager.AUDIOFOCUS_LOSS) {
            emitAudioFocusEvent("lost");
        } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            emitAudioFocusEvent("gain");
        }
    };

    private void emitScreenShareEvent(String status) {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                final String js = "window.dispatchEvent(new CustomEvent('averia:native-screen-share', { detail: { status: '" + status + "' } }));";
                webView.post(() -> webView.evaluateJavascript(js, null));
            }
        } catch (Exception ignored) {}
    }

    private void startScreenShareInternal() {
        runOnUiThread(() -> {
            try {
                if (mediaProjectionManager == null) {
                    mediaProjectionManager = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                }
                if (mediaProjectionManager == null || screenCaptureLauncher == null) {
                    emitScreenShareEvent("cancelled");
                    return;
                }
                Intent captureIntent = mediaProjectionManager.createScreenCaptureIntent();
                screenCaptureLauncher.launch(captureIntent);
            } catch (Exception ignored) {
                emitScreenShareEvent("cancelled");
            }
        });
    }

    private void stopScreenShareInternal() {
        runOnUiThread(() -> {
            try {
                if (mediaProjection != null) {
                    mediaProjection.stop();
                    mediaProjection = null;
                }
            } catch (Exception ignored) {}
            try {
                stopService(new Intent(this, ScreenCaptureService.class));
            } catch (Exception ignored) {}
            emitScreenShareEvent("stopped");
        });
    }

    private void emitAudioFocusEvent(String state) {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                final String js = "window.dispatchEvent(new CustomEvent('averia:audio-focus', { detail: { state: '" + state + "' } }));";
                webView.post(() -> webView.evaluateJavascript(js, null));
            }
        } catch (Exception ignored) {}
    }

    private void requestCallAudioFocusInternal() {
        try {
            if (audioManager == null) {
                audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            }
            if (audioManager == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(attrs)
                    .setOnAudioFocusChangeListener(audioFocusChangeListener)
                    .build();
                audioManager.requestAudioFocus(audioFocusRequest);
            } else {
                audioManager.requestAudioFocus(
                    audioFocusChangeListener,
                    AudioManager.STREAM_VOICE_CALL,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                );
            }
        } catch (Exception ignored) {}
    }

    private void abandonCallAudioFocusInternal() {
        try {
            if (audioManager == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
                audioFocusRequest = null;
            } else {
                audioManager.abandonAudioFocus(audioFocusChangeListener);
            }
        } catch (Exception ignored) {}
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // Register MediaProjection screen-capture result launcher
        mediaProjectionManager = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        screenCaptureLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null && mediaProjectionManager != null) {
                    try {
                        Intent svcIntent = new Intent(this, ScreenCaptureService.class);
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            startForegroundService(svcIntent);
                        } else {
                            startService(svcIntent);
                        }
                        mediaProjection = mediaProjectionManager.getMediaProjection(result.getResultCode(), result.getData());
                        if (mediaProjection != null) {
                            mediaProjection.registerCallback(new MediaProjection.Callback() {
                                @Override
                                public void onStop() {
                                    mediaProjection = null;
                                    try {
                                        stopService(new Intent(MainActivity.this, ScreenCaptureService.class));
                                    } catch (Exception ignored) {}
                                    emitScreenShareEvent("stopped");
                                }
                            }, null);
                            emitScreenShareEvent("started");
                        } else {
                            stopService(svcIntent);
                            emitScreenShareEvent("cancelled");
                        }
                    } catch (Exception ignored) {
                        emitScreenShareEvent("cancelled");
                    }
                } else {
                    emitScreenShareEvent("cancelled");
                }
            }
        );

        // Allow incoming call screens to wake & display over the lock screen
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                    | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            );
        }

        configureWebView();
        createIncomingCallsChannel();
        requestEssentialPermissions();
        requestIgnoreBatteryOptimizationsOnce();
        handleCallIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleCallIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        configureWebView();
        flushPendingCallAction();
    }

    @Override
    public void onDestroy() {
        stopScreenShareInternal();
        super.onDestroy();
    }

    /**
     * Pressing hardware Volume Up/Down ONLY silences ringtone/vibration
     * and NEVER cancels or ends the active/incoming call.
     */
    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN || keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
            AveriaCallMessagingService.stopRingtoneAndVibration();
        }
        return super.onKeyDown(keyCode, event);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                WebSettings settings = webView.getSettings();
                settings.setMediaPlaybackRequiresUserGesture(false);
                webView.addJavascriptInterface(new NativeCallBridge(), "AveriaNativeCall");
            }
        } catch (Exception ignored) {}
    }

    private void handleCallIntent(Intent intent) {
        if (intent == null) return;
        String callAction = intent.getStringExtra("call_action");
        if (callAction == null || callAction.isEmpty()) return;

        // Always silence native ringtone when opening or accepting from notification
        if ("accept".equals(callAction) || "decline".equals(callAction)) {
            AveriaCallMessagingService.cancelCallNotification(this);
        } else {
            AveriaCallMessagingService.stopRingtoneAndVibration();
        }

        try {
            JSONObject json = new JSONObject();
            json.put("action", callAction);
            json.put("session_id", intent.getStringExtra("session_id"));
            json.put("thread_id", intent.getStringExtra("thread_id"));
            json.put("caller_id", intent.getStringExtra("caller_id"));
            json.put("caller_name", intent.getStringExtra("caller_name"));
            json.put("caller_averia_id", intent.getStringExtra("caller_averia_id"));
            json.put("call_type", intent.getStringExtra("call_type"));
            pendingCallActionJson = json;
            flushPendingCallAction();
        } catch (Exception ignored) {}
    }

    private void flushPendingCallAction() {
        if (pendingCallActionJson == null) return;
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                final String payload = pendingCallActionJson.toString();
                WebView webView = getBridge().getWebView();
                webView.post(() -> {
                    String js = "window.__AVERIA_PENDING_CALL_ACTION__ = " + payload + ";"
                        + "window.dispatchEvent(new CustomEvent('averia:native-call-action', { detail: " + payload + " }));";
                    webView.evaluateJavascript(js, null);
                });
            }
        } catch (Exception ignored) {}
    }

    /**
     * JS bridge so the web app can cache Supabase credentials for background Decline PATCH requests
     * and consume/cancel pending call notifications cleanly.
     */
    private class NativeCallBridge {
        @JavascriptInterface
        public void setSupabaseCredentials(String url, String anonKey, String accessToken) {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            prefs.edit()
                .putString("supabase_url", url != null ? url : "")
                .putString("supabase_anon_key", anonKey != null ? anonKey : "")
                .putString("supabase_access_token", accessToken != null ? accessToken : "")
                .apply();
        }

        @JavascriptInterface
        public void cancelIncomingCallNotification() {
            AveriaCallMessagingService.cancelCallNotification(MainActivity.this);
        }

        @JavascriptInterface
        public void dismissIncomingCallNotification() {
            AveriaCallMessagingService.cancelCallNotification(MainActivity.this);
        }

        @JavascriptInterface
        public void clearPendingCallAction() {
            pendingCallActionJson = null;
        }

        @JavascriptInterface
        public String consumePendingCallAction() {
            if (pendingCallActionJson == null) return "";
            String out = pendingCallActionJson.toString();
            pendingCallActionJson = null;
            return out;
        }

        @JavascriptInterface
        public void requestCallAudioFocus() {
            requestCallAudioFocusInternal();
        }

        @JavascriptInterface
        public void abandonCallAudioFocus() {
            abandonCallAudioFocusInternal();
        }

        @JavascriptInterface
        public void startScreenShare() {
            startScreenShareInternal();
        }

        @JavascriptInterface
        public void stopScreenShare() {
            stopScreenShareInternal();
        }
    }

    private void createIncomingCallsChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                INCOMING_CALL_CHANNEL_ID,
                "Incoming Calls",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("High-priority alerts for incoming Averia AI audio and video calls");
            channel.enableVibration(true);
            channel.setVibrationPattern(new long[] { 0, 600, 250, 600 });
            channel.enableLights(true);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            channel.setBypassDnd(true);

            Uri ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            AudioAttributes audioAttrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            channel.setSound(ringtoneUri, audioAttrs);

            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private void requestEssentialPermissions() {
        List<String> needed = new ArrayList<>();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.POST_NOTIFICATIONS);
            }
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.RECORD_AUDIO);
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.CAMERA);
        }

        if (!needed.isEmpty()) {
            ActivityCompat.requestPermissions(
                this,
                needed.toArray(new String[0]),
                REQUEST_CALL_PERMISSIONS
            );
        }
    }

    @SuppressLint("BatteryLife")
    private void requestIgnoreBatteryOptimizationsOnce() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (prefs.getBoolean(KEY_BATTERY_PROMPTED, false)) return;

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName())) {
            prefs.edit().putBoolean(KEY_BATTERY_PROMPTED, true).apply();
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + getPackageName()));
                startActivity(intent);
            } catch (Exception ignored) {
                // Fallback gracefully if OEM blocks the direct dialog
            }
        }
    }
}

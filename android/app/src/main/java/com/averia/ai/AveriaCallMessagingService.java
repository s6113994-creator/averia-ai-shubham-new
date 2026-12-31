package com.averia.ai;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * Custom native FCM service for Averia AI incoming calls.
 * Always fires for high-priority data-only FCM pushes (app closed, background, or locked),
 * wakes the screen, plays ringtone/vibration, and displays an ongoing call notification
 * with working Green "Accept" and Red "Decline" action buttons + fullScreenIntent.
 */
public class AveriaCallMessagingService extends FirebaseMessagingService {

    public static final String CHANNEL_ID = "incoming_calls";
    public static final int CALL_NOTIFICATION_ID = 9001;

    private static Ringtone activeRingtone;
    private static Vibrator activeVibrator;
    private static PowerManager.WakeLock activeWakeLock;

    public static synchronized void stopRingtoneAndVibration() {
        try {
            if (activeRingtone != null && activeRingtone.isPlaying()) {
                activeRingtone.stop();
            }
        } catch (Exception ignored) {}
        activeRingtone = null;

        try {
            if (activeVibrator != null) {
                activeVibrator.cancel();
            }
        } catch (Exception ignored) {}
        activeVibrator = null;

        try {
            if (activeWakeLock != null && activeWakeLock.isHeld()) {
                activeWakeLock.release();
            }
        } catch (Exception ignored) {}
        activeWakeLock = null;
    }

    public static void cancelCallNotification(Context context) {
        stopRingtoneAndVibration();
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            manager.cancel(CALL_NOTIFICATION_ID);
        }
    }

    private static synchronized void startRingtoneAndVibration(Context context) {
        stopRingtoneAndVibration();
        try {
            Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            Ringtone ringtone = RingtoneManager.getRingtone(context.getApplicationContext(), uri);
            if (ringtone != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    ringtone.setLooping(true);
                }
                ringtone.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                );
                ringtone.play();
                activeRingtone = ringtone;
            }
        } catch (Exception ignored) {}

        try {
            Vibrator vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
            if (vibrator != null && vibrator.hasVibrator()) {
                long[] pattern = new long[] { 0, 600, 250, 600 };
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
                } else {
                    vibrator.vibrate(pattern, 0);
                }
                activeVibrator = vibrator;
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String, String> data = message.getData();
        String type = data.get("type");

        if ("call_ended".equals(type) || "call_cancelled".equals(type)) {
            cancelCallNotification(this);
            return;
        }

        if (!"incoming_call".equals(type)) {
            super.onMessageReceived(message);
            return;
        }

        String sessionId = data.getOrDefault("session_id", "");
        String threadId = data.getOrDefault("thread_id", "");
        String callerId = data.getOrDefault("caller_id", "");
        String callerName = data.getOrDefault("caller_name", "Averia Caller");
        String callerAveriaId = data.getOrDefault("caller_averia_id", "");
        String callType = "video".equals(data.get("call_type")) ? "video" : "audio";

        ensureChannel();
        wakeScreen();
        startRingtoneAndVibration(this);
        showIncomingCallNotification(sessionId, threadId, callerId, callerName, callerAveriaId, callType);
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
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

    private void wakeScreen() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                if (activeWakeLock != null && activeWakeLock.isHeld()) {
                    activeWakeLock.release();
                }
                PowerManager.WakeLock wl = pm.newWakeLock(
                    PowerManager.FULL_WAKE_LOCK
                        | PowerManager.ACQUIRE_CAUSES_WAKEUP
                        | PowerManager.ON_AFTER_RELEASE,
                    "averia:incoming_call_wakelock"
                );
                wl.acquire(45_000L);
                activeWakeLock = wl;
            }
        } catch (Exception ignored) {}
    }

    private void showIncomingCallNotification(
        String sessionId,
        String threadId,
        String callerId,
        String callerName,
        String callerAveriaId,
        String callType
    ) {
        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }

        // Content intent (tapping notification opens MainActivity directly to the incoming call screen)
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra("averia_direct_call", true);
        openIntent.putExtra("call_id", sessionId);
        openIntent.putExtra("call_action", "open");
        openIntent.putExtra("session_id", sessionId);
        openIntent.putExtra("thread_id", threadId);
        openIntent.putExtra("caller_id", callerId);
        openIntent.putExtra("caller_name", callerName);
        openIntent.putExtra("caller_averia_id", callerAveriaId);
        openIntent.putExtra("call_type", callType);
        PendingIntent contentPending = PendingIntent.getActivity(this, 101, openIntent, pendingFlags);

        // Full-screen intent (wakes locked phone and launches full-screen incoming call UI)
        Intent fullScreenIntent = new Intent(this, MainActivity.class);
        fullScreenIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        fullScreenIntent.putExtra("averia_direct_call", true);
        fullScreenIntent.putExtra("call_id", sessionId);
        fullScreenIntent.putExtra("call_action", "open");
        fullScreenIntent.putExtra("session_id", sessionId);
        fullScreenIntent.putExtra("thread_id", threadId);
        fullScreenIntent.putExtra("caller_id", callerId);
        fullScreenIntent.putExtra("caller_name", callerName);
        fullScreenIntent.putExtra("caller_averia_id", callerAveriaId);
        fullScreenIntent.putExtra("call_type", callType);
        PendingIntent fullScreenPending = PendingIntent.getActivity(this, 102, fullScreenIntent, pendingFlags);

        // Green Accept button -> opens MainActivity directly with call_action = "accept"
        Intent acceptIntent = new Intent(this, MainActivity.class);
        acceptIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        acceptIntent.putExtra("averia_direct_call", true);
        acceptIntent.putExtra("call_id", sessionId);
        acceptIntent.putExtra("call_action", "accept");
        acceptIntent.putExtra("session_id", sessionId);
        acceptIntent.putExtra("thread_id", threadId);
        acceptIntent.putExtra("caller_id", callerId);
        acceptIntent.putExtra("caller_name", callerName);
        acceptIntent.putExtra("caller_averia_id", callerAveriaId);
        acceptIntent.putExtra("call_type", callType);
        PendingIntent acceptPending = PendingIntent.getActivity(this, 103, acceptIntent, pendingFlags);

        // Red Decline button -> BroadcastReceiver cancels notification, stops ringtone, declines in Supabase
        Intent declineIntent = new Intent(this, CallActionReceiver.class);
        declineIntent.setAction(CallActionReceiver.ACTION_DECLINE);
        declineIntent.putExtra("session_id", sessionId);
        declineIntent.putExtra("thread_id", threadId);
        declineIntent.putExtra("caller_id", callerId);
        declineIntent.putExtra("call_type", callType);
        PendingIntent declinePending = PendingIntent.getBroadcast(this, 104, declineIntent, pendingFlags);

        String subtitle = "video".equals(callType) ? "Incoming Video Call" : "Incoming Voice Call";

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.sym_call_incoming)
            .setContentTitle(callerName)
            .setContentText(subtitle)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setOnlyAlertOnce(false)
            .setColor(Color.parseColor("#10B981"))
            .setContentIntent(contentPending)
            .setFullScreenIntent(fullScreenPending, true);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Person caller = new Person.Builder()
                .setName(callerName)
                .setImportant(true)
                .build();
            NotificationCompat.CallStyle callStyle = NotificationCompat.CallStyle.forIncomingCall(
                caller,
                declinePending,
                acceptPending
            );
            callStyle.setAnswerButtonColorHint(Color.parseColor("#10B981")); // Green Accept
            callStyle.setDeclineButtonColorHint(Color.parseColor("#EF4444")); // Red Decline
            builder.setStyle(callStyle);
        } else {
            builder.addAction(android.R.drawable.ic_menu_close_clear_cancel, "Decline", declinePending);
            builder.addAction(android.R.drawable.sym_action_call, "Accept", acceptPending);
        }

        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            Notification notification = builder.build();
            notification.flags |= Notification.FLAG_INSISTENT;
            manager.notify(CALL_NOTIFICATION_ID, notification);
        }
    }
}

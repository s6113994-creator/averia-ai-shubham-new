package com.averia.ai;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;

/**
 * Foreground Service required by Android 10-14+ (API 29+) for MediaProjection screen sharing.
 * Calls startForeground() with FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION BEFORE acquiring
 * the MediaProjection instance so Android 12/14 never throw SecurityException.
 */
public class ScreenCaptureService extends Service {

    public static final String CHANNEL_ID = "averia_screen_share";
    public static final int NOTIFICATION_ID = 9002;
    public static final String EXTRA_RESULT_CODE = "result_code";
    public static final String EXTRA_RESULT_DATA = "result_data";
    public static final String ACTION_STOP = "com.averia.ai.ACTION_STOP_SCREEN_SHARE";

    public interface Listener {
        void onScreenShareState(String status, String errorMessage);
    }

    private static volatile Listener listener = null;
    private static volatile MediaProjection activeProjection = null;

    public static void setListener(Listener l) {
        listener = l;
    }

    private static void notifyListener(String status, String errorMessage) {
        Listener l = listener;
        if (l != null) {
            l.onScreenShareState(status, errorMessage);
        }
    }

    public static void stopProjection(Context context) {
        try {
            if (activeProjection != null) {
                activeProjection.stop();
                activeProjection = null;
            }
        } catch (Exception ignored) {}
        try {
            context.stopService(new Intent(context, ScreenCaptureService.class));
        } catch (Exception ignored) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            releaseProjection();
            stopSelf();
            notifyListener("stopped", null);
            return START_NOT_STICKY;
        }

        createChannel();
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Averia AI Screen Share")
            .setContentText("Sharing your screen on an active call")
            .setSmallIcon(android.R.drawable.ic_menu_share)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build();

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception e) {
            notifyListener("error", e.getMessage() != null ? e.getMessage() : "Foreground service start failed");
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null) {
            int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED);
            Intent resultData;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                resultData = intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent.class);
            } else {
                resultData = intent.getParcelableExtra(EXTRA_RESULT_DATA);
            }

            if (resultCode == Activity.RESULT_OK && resultData != null) {
                try {
                    MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                    if (mpm == null) {
                        notifyListener("error", "MediaProjectionManager unavailable");
                        stopSelf();
                        return START_NOT_STICKY;
                    }
                    releaseProjection();
                    MediaProjection projection = mpm.getMediaProjection(resultCode, resultData);
                    if (projection == null) {
                        notifyListener("error", "MediaProjection returned null");
                        stopSelf();
                        return START_NOT_STICKY;
                    }
                    projection.registerCallback(new MediaProjection.Callback() {
                        @Override
                        public void onStop() {
                            activeProjection = null;
                            notifyListener("stopped", null);
                            stopSelf();
                        }
                    }, null);
                    activeProjection = projection;
                    notifyListener("started", null);
                } catch (Exception e) {
                    notifyListener("error", e.getMessage() != null ? e.getMessage() : "Failed to acquire MediaProjection");
                    stopSelf();
                    return START_NOT_STICKY;
                }
            }
        }

        return START_NOT_STICKY;
    }

    private void releaseProjection() {
        try {
            if (activeProjection != null) {
                activeProjection.stop();
                activeProjection = null;
            }
        } catch (Exception ignored) {}
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Screen Sharing",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Shown while sharing your screen during an Averia AI call");
            channel.setSound(null, null);
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    @Override
    public void onDestroy() {
        releaseProjection();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

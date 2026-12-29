import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { supabase } from '@/integrations/supabase/client';

let initializedForUser: string | null = null;

/**
 * Registers the native Android high-importance `incoming_calls` notification channel,
 * requests push permissions, and saves the FCM device token into `profiles.push_subscription`.
 * Safe no-op on web browsers.
 */
export async function registerNativePushToken(userId: string): Promise<void> {
  if (!userId || !Capacitor.isNativePlatform() || initializedForUser === userId) return;
  initializedForUser = userId;

  try {
    // Ensure high-importance incoming call channel exists (breaks through Battery Saver / DND)
    try {
      await PushNotifications.createChannel({
        id: 'incoming_calls',
        name: 'Incoming Calls',
        description: 'High-priority alerts for incoming Averia AI audio and video calls',
        importance: 5, // IMPORTANCE_MAX / HIGH
        visibility: 1, // VISIBILITY_PUBLIC
        sound: 'default',
        vibration: true,
        lights: true,
      });
    } catch {
      // Channel already exists on native Android
    }

    const perm = await PushNotifications.checkPermissions();
    let status = perm.receive;
    if (status === 'prompt') {
      const req = await PushNotifications.requestPermissions();
      status = req.receive;
    }
    if (status !== 'granted') return;

    await PushNotifications.addListener('registration', async (token) => {
      try {
        await supabase
          .from('profiles')
          .update({
            push_subscription: {
              platform: 'android',
              provider: 'fcm',
              token: token.value,
              updated_at: new Date().toISOString(),
            },
          })
          .eq('user_id', userId);
      } catch (err) {
        console.warn('[Averia Native Push] Failed saving FCM token:', err);
      }
    });

    await PushNotifications.addListener('registrationError', (err) => {
      console.warn('[Averia Native Push] Registration error:', err.error);
    });

    await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const data = action.notification?.data as { action_url?: string; type?: string } | undefined;
      if (data?.type === 'incoming_call' || data?.action_url === '/chat') {
        if (window.location.pathname !== '/chat') {
          window.location.href = '/chat';
        }
      }
    });

    await PushNotifications.register();
  } catch (err) {
    console.warn('[Averia Native Push] Init skipped:', err);
  }
}

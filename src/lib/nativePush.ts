import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { supabase } from '@/integrations/supabase/client';

let initializedForUser: string | null = null;

/**
 * Registers the native Android FCM device token into `profiles.push_subscription`
 * when running inside Capacitor Android. Safe no-op on web browsers.
 */
export async function registerNativePushToken(userId: string): Promise<void> {
  if (!userId || !Capacitor.isNativePlatform() || initializedForUser === userId) return;
  initializedForUser = userId;

  try {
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

    await PushNotifications.register();
  } catch (err) {
    console.warn('[Averia Native Push] Init skipped:', err);
  }
}

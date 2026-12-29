import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.averia.ai',
  appName: 'Averia AI',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#09090b',
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;

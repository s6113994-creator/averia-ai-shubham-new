import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.averia.ai',
  appName: 'Averia AI',
  webDir: 'dist',
  server: {
    url: 'https://averia-ai.vercel.app',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#0D0E11',
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#0D0E11',
      overlaysWebView: false,
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;

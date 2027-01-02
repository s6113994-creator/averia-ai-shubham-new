import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { toast } from 'sonner';

declare const __APP_BUILD_HASH__: string | undefined;
declare const __APP_VERSION__: string | undefined;

const GITHUB_RELEASES_API =
  'https://api.github.com/repos/s6113994-creator/averia-ai-shubham-new/releases/latest';
const APK_RELEASE_URL =
  'https://github.com/s6113994-creator/averia-ai-shubham-new/releases/latest/download/averia-ai.apk';

const LOCAL_BUILD_HASH = typeof __APP_BUILD_HASH__ !== 'undefined' ? __APP_BUILD_HASH__ : '';
const FALLBACK_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.5';

function compareSemver(a: string, b: string): number {
  const clean = (v: string) =>
    v
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const pa = clean(a);
  const pb = clean(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

interface UpdateContextValue {
  webUpdateAvailable: boolean;
  androidUpdateAvailable: boolean;
  currentVersion: string;
  latestVersion: string | null;
  checking: boolean;
  dismissedForSession: boolean;
  isNativeAndroid: boolean;
  checkForUpdates: (manual?: boolean) => Promise<void>;
  applyWebUpdate: () => void;
  applyAndroidUpdate: () => Promise<void>;
  dismissBanner: () => void;
}

const UpdateContext = createContext<UpdateContextValue>({
  webUpdateAvailable: false,
  androidUpdateAvailable: false,
  currentVersion: FALLBACK_VERSION,
  latestVersion: null,
  checking: false,
  dismissedForSession: false,
  isNativeAndroid: false,
  checkForUpdates: async () => {},
  applyWebUpdate: () => {},
  applyAndroidUpdate: async () => {},
  dismissBanner: () => {},
});

export function useAppUpdates() {
  return useContext(UpdateContext);
}

export function UpdateProvider({ children }: { children: ReactNode }) {
  const isNativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  const [webUpdateAvailable, setWebUpdateAvailable] = useState(false);
  const [androidUpdateAvailable, setAndroidUpdateAvailable] = useState(false);
  const [apkDownloadUrl, setApkDownloadUrl] = useState<string | null>(null);
  const [currentVersion, setCurrentVersion] = useState<string>(FALLBACK_VERSION);
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [dismissedForSession, setDismissedForSession] = useState(false);

  const checkForUpdates = useCallback(
    async (manual = false) => {
      setChecking(true);
      let foundAny = false;
      try {
        // 1) Web / UI build version check
        if (!import.meta.env.DEV) {
          try {
            const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
            if (res.ok) {
              const data = await res.json();
              const remoteHash = String(data?.buildHash || '');
              const remoteVer = String(data?.version || '').trim();
              const isNewerVer = !remoteVer || compareSemver(remoteVer, currentVersion) >= 0;
              if (remoteHash && LOCAL_BUILD_HASH && remoteHash !== LOCAL_BUILD_HASH && isNewerVer) {
                setWebUpdateAvailable(true);
                if (remoteVer && compareSemver(remoteVer, currentVersion) > 0) {
                  setLatestVersion(remoteVer);
                } else {
                  setLatestVersion(null);
                }
                foundAny = true;
              }
            }
          } catch {
            // Silently ignore transient network errors
          }
        }

        // 2) Native Android APK check (Capacitor only)
        if (isNativeAndroid) {
          try {
            const info = await CapApp.getInfo();
            const installedVer = info.version || FALLBACK_VERSION;
            setCurrentVersion(installedVer);

            const res = await fetch(GITHUB_RELEASES_API, {
              headers: { Accept: 'application/vnd.github+json' },
            });
            if (res.ok) {
              const release = await res.json();
              const tag = String(release?.tag_name || '').replace(/^v/i, '').trim();
              const apkAsset = Array.isArray(release?.assets)
                ? release.assets.find((a: any) => String(a?.name || '').toLowerCase().endsWith('.apk'))
                : null;
              const resolvedUrl = apkAsset?.browser_download_url ? String(apkAsset.browser_download_url) : null;
              if (resolvedUrl) setApkDownloadUrl(resolvedUrl);
              const hasApkAsset = Array.isArray(release?.assets) ? Boolean(apkAsset) : true;
              if (tag && hasApkAsset && compareSemver(tag, installedVer) > 0) {
                setAndroidUpdateAvailable(true);
                setLatestVersion(tag);
                foundAny = true;
              } else {
                setAndroidUpdateAvailable(false);
              }
            }
          } catch {
            // Silently ignore offline/rate-limit errors
          }
        }

        if (manual) {
          if (foundAny) {
            setDismissedForSession(false);
            toast.info('A new update is available!');
          } else {
            toast.success(`Already up to date (v${currentVersion})`);
          }
        }
      } finally {
        setChecking(false);
      }
    },
    [currentVersion, isNativeAndroid],
  );

  // Check on mount, focus, and every 5 minutes
  useEffect(() => {
    void checkForUpdates(false);
    const onFocus = () => void checkForUpdates(false);
    window.addEventListener('focus', onFocus);
    const id = window.setInterval(() => void checkForUpdates(false), 5 * 60 * 1000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(id);
    };
  }, [checkForUpdates]);

  const applyWebUpdate = useCallback(() => {
    toast.success('Updated! Reloading…');
    window.setTimeout(() => {
      window.location.reload();
    }, 650);
  }, []);

  const applyAndroidUpdate = useCallback(async () => {
    toast.info('Downloading update...');
    let downloadUrl = apkDownloadUrl;
    if (!downloadUrl) {
      try {
        const res = await fetch(GITHUB_RELEASES_API, {
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (res.ok) {
          const release = await res.json();
          const apkAsset = Array.isArray(release?.assets)
            ? release.assets.find((a: any) => String(a?.name || '').toLowerCase().endsWith('.apk'))
            : null;
          if (apkAsset?.browser_download_url) {
            downloadUrl = String(apkAsset.browser_download_url);
            setApkDownloadUrl(downloadUrl);
          }
        }
      } catch {
        // Fallback below
      }
    }

    const finalUrl = downloadUrl || APK_RELEASE_URL || '/downloads/averia-ai.apk';
    try {
      const opened = window.open(finalUrl, '_system');
      if (!opened) {
        const a = document.createElement('a');
        a.href = finalUrl;
        a.download = 'averia-ai.apk';
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch {
      const a = document.createElement('a');
      a.href = finalUrl;
      a.download = 'averia-ai.apk';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  }, [apkDownloadUrl]);

  const dismissBanner = useCallback(() => {
    setDismissedForSession(true);
  }, []);

  return (
    <UpdateContext.Provider
      value={{
        webUpdateAvailable,
        androidUpdateAvailable,
        currentVersion,
        latestVersion,
        checking,
        dismissedForSession,
        isNativeAndroid,
        checkForUpdates,
        applyWebUpdate,
        applyAndroidUpdate,
        dismissBanner,
      }}
    >
      {children}
    </UpdateContext.Provider>
  );
}

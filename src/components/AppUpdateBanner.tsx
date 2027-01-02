import { Download, RefreshCw, X } from 'lucide-react';
import { useAppUpdates } from '@/contexts/UpdateContext';
import { useCall } from '@/contexts/CallContext';

export function AppUpdateBanner() {
  const {
    webUpdateAvailable,
    androidUpdateAvailable,
    latestVersion,
    dismissedForSession,
    applyWebUpdate,
    applyAndroidUpdate,
    dismissBanner,
  } = useAppUpdates();
  const { activeCall, isCallMinimized, isDirectCallPending } = useCall();

  const inActiveCallOverlay = Boolean(activeCall && !isCallMinimized) || isDirectCallPending;
  const visible = !dismissedForSession && !inActiveCallOverlay && (androidUpdateAvailable || webUpdateAvailable);
  if (!visible) return null;

  const isAndroid = androidUpdateAvailable;

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[200] w-[calc(100%-24px)] max-w-md rounded-2xl border border-emerald-500/35 bg-[#0f131b]/95 backdrop-blur-xl shadow-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="h-8 w-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
          {isAndroid ? (
            <Download className="h-4 w-4 text-emerald-400" />
          ) : (
            <RefreshCw className="h-4 w-4 text-emerald-400" />
          )}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-white truncate">
            {isAndroid ? 'New Android update available' : 'New update available'}
          </p>
          {latestVersion && (
            <p className="text-[10px] text-white/60 font-mono truncate">v{latestVersion}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => (isAndroid ? void applyAndroidUpdate() : applyWebUpdate())}
          className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-semibold transition active:scale-95"
        >
          Update
        </button>
        <button
          type="button"
          onClick={dismissBanner}
          aria-label="Dismiss update banner"
          className="h-7 w-7 rounded-lg flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 transition"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

import { CheckCircle2, Download, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppUpdates } from '@/contexts/UpdateContext';

export function AppUpdatesCard() {
  const {
    webUpdateAvailable,
    androidUpdateAvailable,
    currentVersion,
    latestVersion,
    checking,
    checkForUpdates,
    applyWebUpdate,
    applyAndroidUpdate,
  } = useAppUpdates();

  const hasUpdate = androidUpdateAvailable || webUpdateAvailable;
  const displayVer = latestVersion || currentVersion;

  return (
    <div className="rounded-xl border border-border/50 bg-secondary/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 max-w-lg">
      <div className="flex items-start gap-3">
        <div className="h-10 w-10 rounded-xl bg-primary/10 border border-primary/25 flex items-center justify-center shrink-0">
          {hasUpdate ? (
            <Download className="h-5 w-5 text-emerald-400" />
          ) : (
            <CheckCircle2 className="h-5 w-5 text-emerald-400" />
          )}
        </div>
        <div>
          <p className="font-semibold text-sm">App Updates</p>
          <p className="text-xs text-muted-foreground">
            {hasUpdate
              ? `Update available (v${displayVer})`
              : `Already up to date (v${currentVersion})`}
          </p>
        </div>
      </div>

      {hasUpdate ? (
        <Button
          size="sm"
          onClick={() => (androidUpdateAvailable ? void applyAndroidUpdate() : applyWebUpdate())}
          className="gap-1.5 bg-emerald-500 hover:bg-emerald-400 text-black font-semibold shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          Update Now
        </Button>
      ) : (
        <Button
          size="sm"
          variant="outline"
          disabled={checking}
          onClick={() => void checkForUpdates(true)}
          className="gap-1.5 shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
          {checking ? 'Checking…' : 'Check for updates'}
        </Button>
      )}
    </div>
  );
}

import { useState } from 'react';
import { Download, Smartphone, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { toast } from 'sonner';

const APK_URL = '/downloads/averia-ai.apk';

interface Props {
  variant?: 'hero' | 'card';
  className?: string;
}

export function GetAndroidAppButton({ variant = 'hero', className }: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [checking, setChecking] = useState(false);

  const handleDownload = async () => {
    setChecking(true);
    try {
      const res = await fetch(APK_URL, { method: 'HEAD' });
      const contentType = res.headers.get('content-type') || '';
      const isActualApk =
        res.ok &&
        !contentType.includes('text/html');

      if (isActualApk) {
        const a = document.createElement('a');
        a.href = APK_URL;
        a.download = 'averia-ai.apk';
        document.body.appendChild(a);
        a.click();
        a.remove();
        toast.success('Downloading Averia AI Android APK…');
      } else {
        setModalOpen(true);
      }
    } catch {
      setModalOpen(true);
    } finally {
      setChecking(false);
    }
  };

  return (
    <>
      {variant === 'card' ? (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 max-w-lg">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <Smartphone className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <p className="font-semibold text-sm">Get Android App</p>
              <p className="text-xs text-muted-foreground">
                Native WebRTC calling, loud wake-up ringtones &amp; push notifications.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={() => void handleDownload()}
            disabled={checking}
            className="gap-1.5 bg-emerald-500 hover:bg-emerald-400 text-black font-semibold shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            {checking ? 'Checking…' : 'Get Android App'}
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={() => void handleDownload()}
          disabled={checking}
          className={className ?? 'text-lg px-8 border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-foreground'}
        >
          <Smartphone className="mr-2 h-5 w-5 text-emerald-400" />
          {checking ? 'Checking…' : 'Get Android App'}
        </Button>
      )}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="glass-card max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Smartphone className="h-5 w-5 text-emerald-400" />
              Averia AI for Android
            </DialogTitle>
            <DialogDescription>
              The signed APK build is ready to be uploaded to <code className="text-xs font-mono text-primary">/downloads/averia-ai.apk</code>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="rounded-xl border border-border/50 bg-secondary/25 p-3.5 space-y-2 text-xs text-muted-foreground">
              <p className="flex items-start gap-2 text-foreground font-medium">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                Native Android Capacitor project configured (<code>com.averia.ai</code>)
              </p>
              <p className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                Includes WebRTC camera/mic, full-screen incoming call wake-up, vibration, and FCM push notification permissions.
              </p>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              In the meantime, you can install Averia AI on your Android home screen directly from Chrome menu → <strong>Add to Home screen</strong>.
            </p>
          </div>
          <Button onClick={() => setModalOpen(false)} className="w-full">
            Got it
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

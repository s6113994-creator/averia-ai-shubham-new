import { useEffect, useRef } from 'react';
import type { Track } from 'livekit-client';
import { Camera, MicOff, MonitorUp, Pin, PinOff } from 'lucide-react';
import { UserAvatar } from '@/components/UserAvatar';
import { toast } from 'sonner';

export interface LiveCallParticipant {
  userId: string;
  normalizedId: string;
  name: string;
  avatar: string | null;
  isLocal: boolean;
  muted: boolean;
  cameraEnabled: boolean;
  speaking: boolean;
  videoTrack: Track | null;
  screenShareTrack?: Track | null;
}

interface ParticipantTileProps {
  participant: LiveCallParticipant;
  isPinned?: boolean;
  onTogglePin?: (normalizedId: string) => void;
  compact?: boolean;
  className?: string;
}

export function ParticipantTile({
  participant,
  isPinned = false,
  onTogglePin,
  compact = false,
  className = '',
}: ParticipantTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const isSharingScreen = Boolean(participant.screenShareTrack);
  const activeTrack = participant.screenShareTrack ?? (participant.cameraEnabled ? participant.videoTrack : null);
  const showVideo = Boolean(activeTrack);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !activeTrack) return;

    try {
      activeTrack.attach(el);
      el.muted = true;
      el.play?.().catch(() => {});
    } catch {}

    return () => {
      try {
        activeTrack.detach(el);
      } catch {}
    };
  }, [activeTrack]);

  const handleSnapshot = (e: React.MouseEvent) => {
    e.stopPropagation();
    const videoEl = videoRef.current;
    if (!videoEl || !showVideo || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
      toast.info('Camera is off — no video frame to snapshot');
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = videoEl.videoWidth;
      canvas.height = videoEl.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      if (participant.isLocal && !isSharingScreen) {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `averia-snapshot-${participant.name.replace(/[^a-z0-9_-]/gi, '_')}-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast.success(`Saved snapshot of ${participant.name}`);
    } catch {
      toast.error('Could not capture snapshot');
    }
  };

  return (
    <div
      className={`group relative overflow-hidden rounded-2xl bg-zinc-900/95 border-2 transition-all flex items-center justify-center shadow-xl ${
        isSharingScreen
          ? 'border-cyan-400/75 shadow-cyan-500/15'
          : participant.speaking
            ? 'border-emerald-400 shadow-emerald-500/20'
            : isPinned
              ? 'border-cyan-400/80 shadow-cyan-500/15'
              : 'border-white/10'
      } ${className}`}
    >
      {showVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          controls={false}
          disablePictureInPicture
          {...({ 'webkit-playsinline': 'true' } as any)}
          className={`w-full h-full ${
            isSharingScreen ? 'object-contain bg-black' : 'object-cover'
          } ${participant.isLocal && !isSharingScreen ? '-scale-x-100' : ''}`}
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 p-3">
          <UserAvatar
            url={participant.avatar}
            name={participant.name}
            size={compact ? 'sm' : 'lg'}
          />
        </div>
      )}

      {/* Sharing screen badge */}
      {isSharingScreen && (
        <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/90 text-black text-[10px] font-semibold shadow-md">
          <MonitorUp className="h-2.5 w-2.5 shrink-0" />
          <span>Sharing screen</span>
        </span>
      )}

      {/* Top-right tile controls: Pin/Spotlight + Snapshot */}
      <div
        className={`absolute top-2 right-2 flex items-center gap-1 transition-opacity ${
          isPinned ? 'opacity-100' : 'opacity-90 sm:opacity-0 sm:group-hover:opacity-100'
        }`}
      >
        {showVideo && (
          <button
            type="button"
            data-no-global-motion
            onClick={handleSnapshot}
            title={`Snapshot ${participant.name}`}
            aria-label={`Snapshot ${participant.name}`}
            className="h-7 w-7 rounded-full bg-black/65 hover:bg-black/85 text-white/90 border border-white/15 flex items-center justify-center backdrop-blur-md transition"
          >
            <Camera className="h-3.5 w-3.5" />
          </button>
        )}
        {onTogglePin && (
          <button
            type="button"
            data-no-global-motion
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin(participant.normalizedId);
            }}
            title={isPinned ? 'Unpin participant' : 'Pin / Spotlight participant'}
            aria-label={isPinned ? 'Unpin participant' : 'Pin participant'}
            className={`h-7 w-7 rounded-full border flex items-center justify-center backdrop-blur-md transition ${
              isPinned
                ? 'bg-cyan-400 text-black border-cyan-300'
                : 'bg-black/65 hover:bg-black/85 text-white/90 border-white/15'
            }`}
          >
            {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>

      {/* Bottom-left name & mic status */}
      <span className="absolute bottom-2 left-2 text-[11px] font-medium text-white bg-black/65 backdrop-blur-md px-2 py-0.5 rounded-full flex items-center gap-1 max-w-[85%] truncate border border-white/10">
        <span className="truncate">{participant.isLocal ? `${participant.name} (You)` : participant.name}</span>
        {participant.muted && <MicOff className="h-3 w-3 text-red-400 shrink-0" />}
      </span>
    </div>
  );
}

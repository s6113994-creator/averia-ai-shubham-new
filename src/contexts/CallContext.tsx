import {
  createContext, useContext, useState, useRef, useEffect, useCallback, ReactNode,
} from 'react';
import {
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  ConnectionQuality,
  type RemoteTrack,
  type RemoteTrackPublication,
  type RemoteParticipant,
  type LocalTrackPublication,
} from 'livekit-client';
import {
  Phone, PhoneOff, Video, VideoOff, Mic, MicOff, MonitorUp, Minimize2, Maximize2,
  Volume2, VolumeX, Pause, Play, UserPlus, PenTool, Circle, Smile, Subtitles, Signal,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { UserAvatar } from '@/components/UserAvatar';
import { AddParticipantModal } from '@/components/chat/AddParticipantModal';
import { CallWhiteboardOverlay, type StrokeSegment } from '@/components/call/CallWhiteboardOverlay';
import { ParticipantTile, type LiveCallParticipant } from '@/components/call/ParticipantTile';
import type { ChatProfile } from '@/components/chat/NewChatModal';
import { saveCallRecording } from '@/lib/callRecordingsDb';
import { upsertGroupCallHistory } from '@/lib/groupCallHistory';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { isTableUnavailableForSession, markTableUnavailableIf404 } from '@/lib/supabaseTableGuard';
import { emitSmartChromeOverlay, logUserActivity, pushUserNotification } from '@/lib/activityLedger';
import { registerNativePushToken } from '@/lib/nativePush';
import { toast } from 'sonner';

const sb = supabase as any;
const TAB_ID = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
  ? crypto.randomUUID()
  : `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export interface CallPeer {
  userId: string;
  name: string;
  username?: string | null;
  avatar?: string | null;
  averiaId?: string | null;
}

interface ScreenShareStream {
  id: string;
  participantId: string;
  normalizedId: string;
  participantName: string;
  isLocal: boolean;
  track: Track;
}

interface ActiveCallState {
  sessionId: string;
  threadId: string;
  peer: CallPeer;
  callType: 'audio' | 'video';
  direction: 'outgoing' | 'incoming';
  status: 'ringing' | 'active' | 'on_hold';
  isGroup?: boolean;
  groupName?: string;
}

interface CallContextValue {
  activeCall: ActiveCallState | null;
  isCallMinimized: boolean;
  isDirectCallPending: boolean;
  startCall: (
    peer: CallPeer,
    callType: 'audio' | 'video',
    threadId: string,
    opts?: { isGroup?: boolean; groupName?: string },
  ) => Promise<void>;
  startGroupCall: (peers: CallPeer[], callType: 'audio' | 'video', threadId: string, groupName: string) => Promise<void>;
  inviteParticipant: (profile: ChatProfile) => Promise<void>;
  endCall: (reason?: 'ended' | 'declined' | 'missed' | 'busy') => Promise<void>;
}

const CallContext = createContext<CallContextValue>({
  activeCall: null,
  isCallMinimized: false,
  isDirectCallPending: false,
  startCall: async () => {},
  startGroupCall: async () => {},
  inviteParticipant: async () => {},
  endCall: async () => {},
});

export function useCall() {
  return useContext(CallContext);
}

const formatDuration = (sec: number) => {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const RING_LOCK_NAME = 'averia-call-ring-lock';
const RING_HEARTBEAT_KEY = 'averia_call_ring_lock_heartbeat';

async function fetchLiveKitToken(opts: {
  roomName: string;
  participantIdentity: string;
  participantName: string;
}): Promise<{ token: string; url: string }> {
  const envUrl = ((import.meta.env.VITE_LIVEKIT_URL as string | undefined) || '').trim();

  // 1) Prefer Vercel Edge endpoint /api/livekit-token
  try {
    const res = await fetch('/api/livekit-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.token) {
        return { token: data.token, url: envUrl || data.url || '' };
      }
    }
  } catch {
    // Fall through to Supabase Edge Function
  }

  // 2) Fallback to Supabase Edge Function livekit-token
  const { data, error } = await supabase.functions.invoke('livekit-token', { body: opts });
  if (error || !data?.token) {
    throw new Error(error?.message || data?.error || 'Could not obtain LiveKit access token');
  }
  return { token: data.token, url: envUrl || data.url || '' };
}

async function closeAllServiceWorkerCallNotifications() {
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        const list = await reg.getNotifications({ tag: 'averia-call' }).catch(() => []);
        list.forEach((n) => { try { n.close(); } catch {} });
      }
    }
  } catch {}
}

/**
 * Singleton tone controller (guarantees ONLY ONE ringtone/tone instance plays at a time):
 * - Native Android: silenced so Android's default system ringtone plays exclusively.
 * - Outgoing Caller: soft `/sounds/ringback.mp3` or Web Audio 425 Hz telecom ringback.
 * - Incoming Callee (Desktop/Web): loud `/sounds/ringtone.mp3` or crisp bell melody + vibrate.
 * - Busy / Unavailable tones for call feedback.
 */
function createTonePlayer() {
  let ctx: AudioContext | null = null;
  let timer: number | null = null;
  let vibrateTimer: number | null = null;
  let activeOscs: OscillatorNode[] = [];
  let audioEl: HTMLAudioElement | null = null;
  let activeMode: 'none' | 'ringtone' | 'ringback' | 'busy' | 'unavailable' = 'none';

  const stop = () => {
    activeMode = 'none';
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    if (vibrateTimer !== null) {
      window.clearInterval(vibrateTimer);
      vibrateTimer = null;
    }
    try { navigator.vibrate?.(0); } catch {}

    if (audioEl) {
      try {
        audioEl.pause();
        audioEl.currentTime = 0;
        audioEl.src = '';
      } catch {}
      audioEl = null;
    }

    activeOscs.forEach((o) => {
      try { o.stop(); } catch {}
    });
    activeOscs = [];

    if (ctx) {
      try { void ctx.close(); } catch {}
      ctx = null;
    }
  };

  const playTone = (freq: number, startOffset: number, durationSec: number, gainVal: number) => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      if (!ctx || ctx.state === 'closed') ctx = new AudioCtx();
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;

      const t0 = ctx.currentTime + startOffset;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(gainVal, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + durationSec + 0.03);
      activeOscs.push(osc);
    } catch {}
  };

  const startWebAudioRingback = () => {
    if (activeMode !== 'ringback') return;
    const cycle = () => playTone(425, 0, 1.0, 0.04);
    cycle();
    timer = window.setInterval(cycle, 4000);
  };

  const startWebAudioRingtone = () => {
    if (activeMode !== 'ringtone') return;
    const cycle = () => {
      playTone(880, 0.0, 0.35, 1.0);
      playTone(1174.66, 0.0, 0.35, 0.5);
      playTone(1046.5, 0.38, 0.4, 1.0);
      playTone(1396.91, 0.38, 0.4, 0.45);
      playTone(1318.51, 0.85, 0.55, 1.0);
      playTone(1760, 0.85, 0.55, 0.4);
    };
    cycle();
    timer = window.setInterval(cycle, 2200);
  };

  const startRingback = () => {
    if (activeMode === 'ringback') return;
    stop();
    activeMode = 'ringback';
    try {
      const el = new Audio('/sounds/ringback.mp3');
      el.loop = true;
      el.volume = 0.3;
      audioEl = el;
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (activeMode === 'ringback') {
            audioEl = null;
            startWebAudioRingback();
          }
        });
      }
    } catch {
      startWebAudioRingback();
    }
  };

  const startRingtone = () => {
    const isNativeAndroid =
      Boolean((window as any).AveriaNativeCall) ||
      Boolean((window as any).Capacitor?.isNativePlatform?.());
    if (isNativeAndroid) return; // Let Android's default system ringtone play exclusively

    if (activeMode === 'ringtone') return;
    stop();
    activeMode = 'ringtone';
    const triggerVibrate = () => {
      try { navigator.vibrate?.([600, 250, 600]); } catch {}
    };
    triggerVibrate();
    vibrateTimer = window.setInterval(triggerVibrate, 2100);

    try {
      const el = new Audio('/sounds/ringtone.mp3');
      el.loop = true;
      el.volume = 1.0;
      audioEl = el;
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (activeMode === 'ringtone') {
            audioEl = null;
            startWebAudioRingtone();
          }
        });
      }
    } catch {
      startWebAudioRingtone();
    }
  };

  const playBusyTone = () => {
    stop();
    activeMode = 'busy';
    for (let i = 0; i < 3; i++) {
      const off = i * 0.7;
      playTone(480, off, 0.35, 0.14);
      playTone(620, off, 0.35, 0.14);
    }
    window.setTimeout(() => {
      if (activeMode === 'busy') stop();
    }, 2300);
  };

  const playUnavailableTone = () => {
    stop();
    activeMode = 'unavailable';
    playTone(587.33, 0.0, 0.25, 0.1);
    playTone(440.0, 0.26, 0.25, 0.1);
    playTone(329.63, 0.52, 0.38, 0.1);
    window.setTimeout(() => {
      if (activeMode === 'unavailable') stop();
    }, 1100);
  };

  return { startRingtone, startRingback, playBusyTone, playUnavailableTone, stop };
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { user, session } = useAuth();
  const [call, setCall] = useState<ActiveCallState | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [isRemoteScreenSharing, setIsRemoteScreenSharing] = useState(false);
  const [videoFitMode, setVideoFitMode] = useState<'auto' | 'contain' | 'cover'>('auto');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [duration, setDuration] = useState(0);
  const [hasRemoteVideoFrame, setHasRemoteVideoFrame] = useState(false);
  const [isDirectCallPending, setIsDirectCallPending] = useState<boolean>(() =>
    typeof window !== 'undefined' ? Boolean((window as any).__AVERIA_DIRECT_CALL__) : false
  );
  const [addParticipantOpen, setAddParticipantOpen] = useState(false);
  const [liveParticipants, setLiveParticipants] = useState<LiveCallParticipant[]>([]);
  const [screenShares, setScreenShares] = useState<ScreenShareStream[]>([]);
  const [activeScreenShareId, setActiveScreenShareId] = useState<string | null>(null);
  const [whiteboardPresenter, setWhiteboardPresenter] = useState<string | null>(null);
  const [whiteboardTab, setWhiteboardTab] = useState<'whiteboard' | 'code'>('whiteboard');
  const [ringingInvites, setRingingInvites] = useState<{ userId: string; name: string }[]>([]);
  const [pinnedUserId, setPinnedUserId] = useState<string | null>(null);
  const [codeCanvasContent, setCodeCanvasContent] = useState('');
  const knownProfilesRef = useRef<Map<string, { name: string; avatar: string | null }>>(new Map());

  // Phase 3 states
  const [whiteboardOpen, setWhiteboardOpen] = useState(false);
  const [remoteStroke, setRemoteStroke] = useState<StrokeSegment | null>(null);
  const [remoteClearTick, setRemoteClearTick] = useState(0);
  const [recording, setRecording] = useState(false);
  const [peerRecording, setPeerRecording] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [floatingReactions, setFloatingReactions] = useState<{ id: string; emoji: string; left: number }[]>([]);
  const [callStats, setCallStats] = useState<{ rttMs: number | null; resolution: string | null; quality: 1 | 2 | 3 }>({
    rttMs: null,
    resolution: null,
    quality: 3,
  });
  const [dataSaver, setDataSaver] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(false);
  const [liveCaption, setLiveCaption] = useState('');
  const [zoomScale, setZoomScale] = useState(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // ---- All refs declared strictly before callbacks & effects (zero TDZ risk) ----
  const roomRef = useRef<Room | null>(null);
  const connectedRoomIdRef = useRef<string | null>(null);
  const connectingRoomIdRef = useRef<string | null>(null);
  const remoteScreenTrackRef = useRef<RemoteTrack | null>(null);
  const remoteCameraTrackRef = useRef<RemoteTrack | null>(null);
  const openedFromCallNotificationRef = useRef<boolean>(
    typeof window !== 'undefined'
      ? Boolean((window as any).__AVERIA_DIRECT_CALL__) ||
          new URLSearchParams(window.location.search).get('callAction') === 'answer'
      : false
  );
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef<number>(1);
  const panStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const lastTapRef = useRef<number>(0);
  const tabChannelRef = useRef<BroadcastChannel | null>(null);
  const ringLeaderSessionRef = useRef<string | null>(null);
  const hasRingLockRef = useRef<boolean>(false);
  const releaseRingLockRef = useRef<(() => void) | null>(null);
  const ringHeartbeatTimerRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const recordingStartedAtRef = useRef<number>(0);
  const recognitionRef = useRef<any>(null);
  const transcriptLinesRef = useRef<string[]>([]);
  const mutedRef = useRef<boolean>(false);
  const speakerMutedRef = useRef<boolean>(false);
  const camOffRef = useRef<boolean>(false);
  const isScreenSharingRef = useRef<boolean>(false);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const screenShareVideoRef = useRef<HTMLVideoElement | null>(null);
  const hadRemoteParticipantRef = useRef<boolean>(false);
  const callStartedAtRef = useRef<string | null>(null);
  const callRef = useRef<ActiveCallState | null>(null);
  const activeCallIdRef = useRef<string | null>(null);
  const toneRef = useRef(createTonePlayer());
  const missTimerRef = useRef<number | null>(null);
  const signalChRef = useRef<any>(null);
  const desktopNotifRef = useRef<Notification | null>(null);
  const accessTokenRef = useRef<string>('');
  const pendingNativeConsumedRef = useRef<boolean>(false);

  useEffect(() => {
    accessTokenRef.current = session?.access_token || '';
  }, [session?.access_token]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = speakerMuted;
    }
  }, [speakerMuted]);

  useEffect(() => {
    camOffRef.current = camOff;
  }, [camOff]);

  // Pre-unlock Web Audio on user interaction so incoming call ringtones play reliably in background tabs
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let unlocked = false;
    const unlock = () => {
      if (unlocked) return;
      unlocked = true;
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          gain.gain.value = 0.0001;
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(0);
          osc.stop(ctx.currentTime + 0.01);
          window.setTimeout(() => { try { void ctx.close(); } catch {} }, 150);
        }
      } catch {}
    };
    window.addEventListener('pointerdown', unlock, { passive: true, once: true });
    window.addEventListener('keydown', unlock, { passive: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // ---- Leaf callbacks (zero forward references) ----
  const releaseRingLock = useCallback((sessionId?: string) => {
    if (ringHeartbeatTimerRef.current !== null) {
      window.clearInterval(ringHeartbeatTimerRef.current);
      ringHeartbeatTimerRef.current = null;
    }
    if (releaseRingLockRef.current) {
      try { releaseRingLockRef.current(); } catch {}
      releaseRingLockRef.current = null;
    }
    if (hasRingLockRef.current) {
      try {
        const raw = localStorage.getItem(RING_HEARTBEAT_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.tabId === TAB_ID || (sessionId && parsed?.sessionId === sessionId)) {
            localStorage.removeItem(RING_HEARTBEAT_KEY);
          }
        }
      } catch {}
    }
    hasRingLockRef.current = false;
  }, []);

  const dismissNativeAndDesktopNotifications = useCallback((sessionId?: string) => {
    try { toneRef.current.stop(); } catch {}
    try {
      (window as any)?.AveriaNativeCall?.dismissIncomingCallNotification?.();
      (window as any)?.AveriaNativeCall?.cancelIncomingCallNotification?.();
    } catch {}
    if (desktopNotifRef.current) {
      try { desktopNotifRef.current.close(); } catch {}
      desktopNotifRef.current = null;
    }
    const globalNotif = (window as any)?.__AVERIA_DESKTOP_NOTIF__ as Notification | null | undefined;
    if (globalNotif) {
      try { globalNotif.close(); } catch {}
      (window as any).__AVERIA_DESKTOP_NOTIF__ = null;
    }
    releaseRingLock(sessionId);
    void closeAllServiceWorkerCallNotifications();
  }, [releaseRingLock]);

  const broadcastTabSync = useCallback((action: 'claim_ring' | 'accepted' | 'declined' | 'ended', sessionId: string) => {
    try {
      tabChannelRef.current?.postMessage({ action, sessionId, tabId: TAB_ID, ts: Date.now() });
    } catch {}
  }, []);

  const stopTonesAndTimers = useCallback(() => {
    toneRef.current.stop();
    if (missTimerRef.current !== null) {
      window.clearTimeout(missTimerRef.current);
      missTimerRef.current = null;
    }
  }, []);

  const clearCallNotifications = useCallback(async () => {
    if (!user || isTableUnavailableForSession('notifications')) return;
    try {
      await sb
        .from('notifications')
        .update({ read: true, is_read: true })
        .eq('user_id', user.id)
        .eq('type', 'call')
        .eq('read', false);
    } catch {}
  }, [user]);

  const resolveCallerProfile = useCallback(async (callerId: string): Promise<CallPeer> => {
    let peer: CallPeer = { userId: callerId, name: 'Incoming Caller', avatar: null, averiaId: null };
    try {
      const rpc = await sb.rpc('get_public_profiles', { user_ids: [callerId] });
      const p = !rpc.error && Array.isArray(rpc.data) ? rpc.data[0] : null;
      if (p) {
        return {
          userId: callerId,
          name: p.display_name || p.full_name || (p.username ? `@${p.username}` : 'Incoming Caller'),
          username: p.username ?? null,
          avatar: p.avatar_url ?? null,
          averiaId: p.averia_id ?? null,
        };
      }
      const { data: prof } = await sb
        .from('profiles')
        .select('display_name, full_name, username, avatar_url, averia_id')
        .eq('user_id', callerId)
        .maybeSingle();
      if (prof) {
        peer = {
          userId: callerId,
          name: prof.display_name || prof.full_name || (prof.username ? `@${prof.username}` : 'Incoming Caller'),
          username: prof.username ?? null,
          avatar: prof.avatar_url ?? null,
          averiaId: prof.averia_id ?? null,
        };
      }
    } catch {}
    return peer;
  }, []);

  const disconnectLiveKitRoom = useCallback(() => {
    const room = roomRef.current;
    roomRef.current = null;
    connectedRoomIdRef.current = null;
    connectingRoomIdRef.current = null;
    if (room) {
      try {
        void room.disconnect(true);
      } catch {}
    }
    try { (window as any)?.AveriaNativeCall?.stopScreenShare?.(); } catch {}
    isScreenSharingRef.current = false;
    setSharing(false);
    setIsRemoteScreenSharing(false);
  }, []);

  const cleanupMedia = useCallback((preserveTone = false) => {
    if (!preserveTone) {
      stopTonesAndTimers();
    } else if (missTimerRef.current !== null) {
      window.clearTimeout(missTimerRef.current);
      missTimerRef.current = null;
    }
    try { (window as any)?.AveriaNativeCall?.abandonCallAudioFocus?.(); } catch {}

    disconnectLiveKitRoom();
    setLiveParticipants([]);
    setScreenShares([]);
    setActiveScreenShareId(null);
    setWhiteboardPresenter(null);
    setRingingInvites([]);
    setPinnedUserId(null);
    setCodeCanvasContent('');
    setAddParticipantOpen(false);
    hadRemoteParticipantRef.current = false;
    callStartedAtRef.current = null;
    setWhiteboardOpen(false);
    setReactionsOpen(false);
    setPeerRecording(false);
    setDataSaver(false);
    setCaptionsOn(false);
    setLiveCaption('');
    setCallStats({ rttMs: null, resolution: null, quality: 3 });

    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try { recorderRef.current.stop(); } catch {}
    }
    recorderRef.current = null;
    setRecording(false);

    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch {}
      recognitionRef.current = null;
    }

    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;

    activeCallIdRef.current = null;
    ringLeaderSessionRef.current = null;
    setMuted(false);
    mutedRef.current = false;
    setSpeakerMuted(false);
    speakerMutedRef.current = false;
    setCamOff(false);
    camOffRef.current = false;
    setVideoFitMode('auto');
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
    remoteScreenTrackRef.current = null;
    remoteCameraTrackRef.current = null;
    setMinimized(false);
    setHasRemoteVideoFrame(false);
    setIsDirectCallPending(false);
    try { (window as any).__AVERIA_DIRECT_CALL__ = null; } catch {}
    dismissNativeAndDesktopNotifications();
  }, [stopTonesAndTimers, disconnectLiveKitRoom, dismissNativeAndDesktopNotifications]);

  const returnToPreviousTaskIfNeeded = useCallback(() => {
    if (openedFromCallNotificationRef.current) {
      openedFromCallNotificationRef.current = false;
      try {
        (window as any)?.AveriaNativeCall?.returnToPreviousTask?.();
      } catch {}
    }
  }, []);

  // ---- Connect to LiveKit Room (adaptiveStream + dynacast + AEC/NS/AGC) ----
  const connectLiveKitRoom = useCallback(async (sessionId: string, callType: 'audio' | 'video') => {
    if (!user) return;
    if (connectedRoomIdRef.current === sessionId || connectingRoomIdRef.current === sessionId) return;
    connectingRoomIdRef.current = sessionId;

    try {
      const displayName =
        (user.user_metadata?.display_name as string) ||
        (user.user_metadata?.full_name as string) ||
        user.email?.split('@')[0] ||
        'Averia User';

      const { token, url } = await fetchLiveKitToken({
        roomName: sessionId,
        participantIdentity: user.id,
        participantName: displayName,
      });

      if (!url) {
        throw new Error('VITE_LIVEKIT_URL is not configured.');
      }

      // Abort if user hung up while fetching token
      if (activeCallIdRef.current !== sessionId) {
        connectingRoomIdRef.current = null;
        return;
      }

      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        audioCaptureDefaults: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        videoCaptureDefaults: {
          facingMode: 'user',
          resolution: VideoPresets.h720.resolution,
        },
      });

      const attachRemoteTrack = (track: RemoteTrack, pub: RemoteTrackPublication) => {
        if (track.kind === Track.Kind.Video && remoteVideoRef.current) {
          if (pub.source === Track.Source.ScreenShare) {
            remoteScreenTrackRef.current = track;
            // Prioritize screen share over camera track on main remote video element
            if (remoteCameraTrackRef.current) {
              try { remoteCameraTrackRef.current.detach(remoteVideoRef.current); } catch {}
            }
            track.attach(remoteVideoRef.current);
            remoteVideoRef.current.muted = false;
            remoteVideoRef.current.play?.().catch(() => {});
            setHasRemoteVideoFrame(true);
            setIsRemoteScreenSharing(true);
          } else {
            remoteCameraTrackRef.current = track;
            if (!remoteScreenTrackRef.current) {
              track.attach(remoteVideoRef.current);
              remoteVideoRef.current.muted = false;
              remoteVideoRef.current.play?.().catch(() => {});
              setHasRemoteVideoFrame(true);
            }
          }
          const h = pub.dimensions?.height;
          if (h) {
            setCallStats((prev) => ({ ...prev, resolution: `${h}p` }));
          }
        } else if (track.kind === Track.Kind.Audio && remoteAudioRef.current) {
          track.attach(remoteAudioRef.current);
          remoteAudioRef.current.muted = speakerMutedRef.current;
          remoteAudioRef.current.play?.().catch(() => {});
        }
      };

      const syncLiveParticipants = () => {
        const map = new Map<string, LiveCallParticipant>();
        const nextShares: ScreenShareStream[] = [];
        const local = room.localParticipant;
        const localNorm = (local.identity || user.id).trim().toLowerCase();
        const localCamPub = local.getTrackPublication(Track.Source.Camera);
        const localCamTrack = localCamPub?.track ?? null;
        const localSharePub = local.getTrackPublication(Track.Source.ScreenShare);
        const localShareTrack = localSharePub?.track ?? null;
        const localMeta = knownProfilesRef.current.get(localNorm);
        const localName = local.name || localMeta?.name || displayName;

        if (localShareTrack && !localSharePub?.isMuted) {
          nextShares.push({
            id: `share:${localNorm}`,
            participantId: local.identity || user.id,
            normalizedId: localNorm,
            participantName: localName,
            isLocal: true,
            track: localShareTrack,
          });
        }

        map.set(localNorm, {
          userId: local.identity || user.id,
          normalizedId: localNorm,
          name: localName,
          avatar: localMeta?.avatar ?? (user.user_metadata?.avatar_url as string | null) ?? null,
          isLocal: true,
          muted: !local.isMicrophoneEnabled,
          cameraEnabled: Boolean(local.isCameraEnabled && localCamTrack && !localCamPub?.isMuted),
          speaking: local.isSpeaking,
          videoTrack: localCamTrack,
          screenShareTrack: localShareTrack && !localSharePub?.isMuted ? localShareTrack : null,
        });

        room.remoteParticipants.forEach((p: RemoteParticipant) => {
          const normId = p.identity.trim().toLowerCase();
          if (!normId || normId === localNorm) return;
          const camPub = p.getTrackPublication(Track.Source.Camera);
          const camTrack = camPub?.isSubscribed ? (camPub.track ?? null) : null;
          const camOn = Boolean(camPub?.isSubscribed && !camPub.isMuted && camTrack);
          const sharePub = p.getTrackPublication(Track.Source.ScreenShare);
          const shareTrack = sharePub?.isSubscribed && !sharePub.isMuted ? (sharePub.track ?? null) : null;
          const cached = knownProfilesRef.current.get(normId);
          const resolvedName = cached?.name || p.name || 'Participant';

          if (!cached && p.identity) {
            void resolveCallerProfile(p.identity).then((prof) => {
              knownProfilesRef.current.set(normId, { name: prof.name, avatar: prof.avatar ?? null });
              setLiveParticipants((prev) =>
                prev.map((item) =>
                  item.normalizedId === normId
                    ? { ...item, name: prof.name, avatar: prof.avatar ?? null }
                    : item
                )
              );
              setScreenShares((prev) =>
                prev.map((sh) =>
                  sh.normalizedId === normId ? { ...sh, participantName: prof.name } : sh
                )
              );
            });
          }

          if (shareTrack) {
            nextShares.push({
              id: `share:${normId}`,
              participantId: p.identity,
              normalizedId: normId,
              participantName: resolvedName,
              isLocal: false,
              track: shareTrack,
            });
          }

          map.set(normId, {
            userId: p.identity,
            normalizedId: normId,
            name: resolvedName,
            avatar: cached?.avatar ?? null,
            isLocal: false,
            muted: !p.isMicrophoneEnabled,
            cameraEnabled: camOn,
            speaking: p.isSpeaking,
            videoTrack: camTrack,
            screenShareTrack: shareTrack,
          });
        });

        const nextList = Array.from(map.values());
        setLiveParticipants(nextList);
        setScreenShares(nextShares);
        setIsRemoteScreenSharing(nextShares.some((s) => !s.isLocal));
        setActiveScreenShareId((prev) => {
          if (nextShares.length === 0) return null;
          if (prev && nextShares.some((s) => s.id === prev)) return prev;
          return nextShares[0].id;
        });

        setRingingInvites((prev) =>
          prev.filter((inv) => !map.has(inv.userId.trim().toLowerCase()))
        );
        if (room.remoteParticipants.size > 0) {
          hadRemoteParticipantRef.current = true;
        }
        if (room.remoteParticipants.size > 1) {
          setCall((prev) => (prev && !prev.isGroup ? { ...prev, isGroup: true } : prev));
        }

        // Auto-end call when all other participants have left (never leave user stuck alone)
        if (
          room.remoteParticipants.size === 0 &&
          hadRemoteParticipantRef.current &&
          activeCallIdRef.current === sessionId
        ) {
          hadRemoteParticipantRef.current = false;
          toast.info('Call ended');
          window.setTimeout(() => {
            if (activeCallIdRef.current === sessionId) {
              void endCall('ended');
            }
          }, 150);
        }
      };

      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, pub: RemoteTrackPublication) => {
        attachRemoteTrack(track, pub);
        syncLiveParticipants();
      });

      room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, pub: RemoteTrackPublication) => {
        try { track.detach(); } catch {}
        if (pub.source === Track.Source.ScreenShare) {
          remoteScreenTrackRef.current = null;
          setZoomScale(1);
          setPanOffset({ x: 0, y: 0 });
          if (remoteCameraTrackRef.current && remoteVideoRef.current) {
            remoteCameraTrackRef.current.attach(remoteVideoRef.current);
            remoteVideoRef.current.play?.().catch(() => {});
            setHasRemoteVideoFrame(true);
          } else {
            setHasRemoteVideoFrame(false);
          }
        } else if (track.kind === Track.Kind.Video) {
          remoteCameraTrackRef.current = null;
          if (!remoteScreenTrackRef.current) {
            setHasRemoteVideoFrame(false);
          }
        }
        syncLiveParticipants();
      });

      room.on(RoomEvent.LocalTrackPublished, (pub: LocalTrackPublication) => {
        if (pub.source === Track.Source.Camera && pub.track && localVideoRef.current) {
          pub.track.attach(localVideoRef.current);
          localVideoRef.current.muted = true;
          localVideoRef.current.play?.().catch(() => {});
        }
        syncLiveParticipants();
      });

      room.on(RoomEvent.LocalTrackUnpublished, (pub: LocalTrackPublication) => {
        if (pub.source === Track.Source.Camera && localVideoRef.current) {
          localVideoRef.current.srcObject = null;
        }
        if (pub.source === Track.Source.ScreenShare) {
          isScreenSharingRef.current = false;
          setSharing(false);
        }
        syncLiveParticipants();
      });
      room.on(RoomEvent.TrackMuted, syncLiveParticipants);
      room.on(RoomEvent.TrackUnmuted, syncLiveParticipants);
      room.on(RoomEvent.ConnectionQualityChanged, (quality: ConnectionQuality, participant) => {
        if (participant.identity === user.id || participant instanceof Object) {
          const bars: 1 | 2 | 3 =
            quality === ConnectionQuality.Excellent
              ? 3
              : quality === ConnectionQuality.Good
                ? 2
                : 1;
          setCallStats((prev) => ({ ...prev, quality: bars }));
        }
      });

      room.on(RoomEvent.ParticipantConnected, syncLiveParticipants);
      room.on(RoomEvent.ParticipantDisconnected, syncLiveParticipants);
      room.on(RoomEvent.ActiveSpeakersChanged, syncLiveParticipants);

      await room.connect(url, token);

      // Re-check if call ended during connect handshake
      if (activeCallIdRef.current !== sessionId) {
        void room.disconnect(true);
        connectingRoomIdRef.current = null;
        return;
      }

      roomRef.current = room;
      connectedRoomIdRef.current = sessionId;
      connectingRoomIdRef.current = null;

      // Enable mic & camera cleanly via LiveKit
      await room.localParticipant.setMicrophoneEnabled(!mutedRef.current);
      if (callType === 'video') {
        await room.localParticipant.setCameraEnabled(!camOffRef.current);
        const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
        if (camPub?.track && localVideoRef.current) {
          camPub.track.attach(localVideoRef.current);
          localVideoRef.current.muted = true;
          localVideoRef.current.play?.().catch(() => {});
        }
      }

      // Attach any tracks that were already published before we joined
      room.remoteParticipants.forEach((participant) => {
        participant.trackPublications.forEach((pub) => {
          if (pub.isSubscribed && pub.track) {
            attachRemoteTrack(pub.track as RemoteTrack, pub);
          }
        });
      });

      syncLiveParticipants();
      try { (window as any)?.AveriaNativeCall?.requestCallAudioFocus?.(); } catch {}
    } catch (err: any) {
      connectingRoomIdRef.current = null;
      toast.error(err?.message || 'Failed to connect call audio/video');
    }
  }, [resolveCallerProfile, user]);

  const endCall = useCallback(async (reason: 'ended' | 'declined' | 'missed' | 'busy' = 'ended') => {
    const active = callRef.current;
    const sid = active?.sessionId || activeCallIdRef.current;
    const playToneAfter = reason === 'busy' || reason === 'missed';
    const liveRemoteCount = roomRef.current ? roomRef.current.remoteParticipants.size : 0;
    const isGroupSoloLeave = Boolean(
      reason === 'ended' &&
      (active?.isGroup || liveRemoteCount > 1) &&
      liveRemoteCount > 0
    );

    const savedTranscript = transcriptLinesRef.current.join(' ').trim();
    transcriptLinesRef.current = [];
    if (savedTranscript && user && active?.peer.userId) {
      try {
        await sb.from('user_personal_chats').insert({
          sender_id: user.id,
          receiver_id: active.peer.userId,
          content: `📝 Call Transcript (${active.peer.name}):\n${savedTranscript.slice(0, 1500)}`,
          kind: 'text',
        });
        toast.success('Call transcript saved to chat');
      } catch {}
    }

    if (isGroupSoloLeave) {
      if (user && active?.isGroup) {
        const dur = callStartedAtRef.current
          ? Math.max(1, Math.round((Date.now() - new Date(callStartedAtRef.current).getTime()) / 1000))
          : null;
        upsertGroupCallHistory(user.id, {
          id: active.sessionId,
          threadId: active.threadId,
          groupId: active.threadId,
          groupName: active.groupName || active.peer.name,
          callerId: active.direction === 'outgoing' ? user.id : active.peer.userId,
          callType: active.callType,
          status: 'ended',
          direction: active.direction,
          participantCount: Math.max(2, liveRemoteCount + 1),
          participantIds: [],
          startedAt: callStartedAtRef.current || new Date().toISOString(),
          endedAt: new Date().toISOString(),
          durationSec: dur,
        });
      }
      // WhatsApp-style solo leave: disconnect local participant ONLY, keep group call alive for others
      dismissNativeAndDesktopNotifications();
      cleanupMedia(false);
      setCall(null);
      void clearCallNotifications();
      returnToPreviousTaskIfNeeded();
      return;
    }

    if (user && active?.isGroup && sid) {
      const dur = callStartedAtRef.current
        ? Math.max(1, Math.round((Date.now() - new Date(callStartedAtRef.current).getTime()) / 1000))
        : null;
      upsertGroupCallHistory(user.id, {
        id: sid,
        threadId: active.threadId,
        groupId: active.threadId,
        groupName: active.groupName || active.peer.name,
        callerId: active.direction === 'outgoing' ? user.id : active.peer.userId,
        callType: active.callType,
        status: reason,
        direction: active.direction,
        participantCount: Math.max(2, liveRemoteCount + 1),
        participantIds: [],
        startedAt: callStartedAtRef.current || new Date().toISOString(),
        endedAt: new Date().toISOString(),
        durationSec: reason === 'ended' ? dur : null,
      });
    }

    if (sid) {
      broadcastTabSync(reason === 'declined' ? 'declined' : 'ended', sid);
    }

    dismissNativeAndDesktopNotifications();
    cleanupMedia(playToneAfter);
    setCall(null);
    void clearCallNotifications();
    returnToPreviousTaskIfNeeded();

    if (reason === 'busy') toneRef.current.playBusyTone();
    else if (reason === 'missed') toneRef.current.playUnavailableTone();

    if (sid) {
      signalChRef.current?.send({
        type: 'broadcast',
        event: 'call_ended',
        payload: { sessionId: sid, reason },
      });
    }

    if (!sid || isTableUnavailableForSession('call_sessions')) return;
    const { error } = await sb
      .from('call_sessions')
      .update({ status: reason, ended_at: new Date().toISOString() })
      .eq('id', sid);
    if (error) markTableUnavailableIf404('call_sessions', error);
    if (user && active) {
      void logUserActivity({
        userId: user.id,
        category: 'call',
        action: `call_${reason}`,
        summary: `${active.callType === 'video' ? 'Video' : 'Audio'} call with ${active.peer.name} (${reason})`,
      });
    }
  }, [broadcastTabSync, cleanupMedia, clearCallNotifications, dismissNativeAndDesktopNotifications, returnToPreviousTaskIfNeeded, user]);

  const handleIncomingCallPayload = useCallback(async (row: any) => {
    if (!user || !row?.id || row.callee_id !== user.id || row.status !== 'ringing') return;
    if (activeCallIdRef.current === row.id) return;

    if (activeCallIdRef.current && activeCallIdRef.current !== row.id) {
      signalChRef.current?.send({
        type: 'broadcast',
        event: 'call_ended',
        payload: { sessionId: row.id, reason: 'busy' },
      });
      await sb.from('call_sessions').update({ status: 'busy', ended_at: new Date().toISOString() }).eq('id', row.id);
      return;
    }

    activeCallIdRef.current = row.id;
    const peer = await resolveCallerProfile(row.caller_id);
    if (row.caller_id) {
      knownProfilesRef.current.set(String(row.caller_id).trim().toLowerCase(), {
        name: peer.name,
        avatar: peer.avatar ?? null,
      });
    }
    const isGroup = Boolean(row.is_group);
    const groupName = typeof row.group_name === 'string' && row.group_name ? row.group_name : undefined;
    const incomingType: 'audio' | 'video' = row.call_type === 'video' ? 'video' : 'audio';
    callStartedAtRef.current = new Date().toISOString();

    if (isGroup) {
      upsertGroupCallHistory(user.id, {
        id: row.id,
        threadId: row.thread_id || '',
        groupId: row.thread_id || '',
        groupName: groupName || peer.name,
        callerId: row.caller_id || '',
        callType: incomingType,
        status: 'ringing',
        direction: 'incoming',
        participantCount: 2,
        participantIds: row.caller_id ? [row.caller_id] : [],
        startedAt: callStartedAtRef.current,
      });
    }

    setCall({
      sessionId: row.id,
      threadId: row.thread_id,
      peer: groupName ? { ...peer, name: groupName } : peer,
      callType: incomingType,
      direction: 'incoming',
      status: 'ringing',
      isGroup,
      groupName,
    });

    // Strict single-tab lock using Web Locks API + localStorage heartbeat + BroadcastChannel
    // Guarantees ONLY 1 tab ever rings or displays a notification even with 1000 open tabs.
    const tryAcquireAndRing = async () => {
      if (callRef.current?.sessionId !== row.id || callRef.current?.status !== 'ringing') return;

      // Secondary guard: check fresh localStorage heartbeat from another tab
      try {
        const raw = localStorage.getItem(RING_HEARTBEAT_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          const isFresh = Date.now() - Number(parsed?.ts || 0) < 4000;
          if (isFresh && parsed?.sessionId === row.id && parsed?.tabId !== TAB_ID) {
            ringLeaderSessionRef.current = row.id;
            return;
          }
        }
      } catch {}

      const executeAsLeader = () => {
        if (callRef.current?.sessionId !== row.id || callRef.current?.status !== 'ringing') return;
        hasRingLockRef.current = true;
        ringLeaderSessionRef.current = row.id;
        broadcastTabSync('claim_ring', row.id);

        const writeHeartbeat = () => {
          try {
            localStorage.setItem(
              RING_HEARTBEAT_KEY,
              JSON.stringify({ sessionId: row.id, tabId: TAB_ID, ts: Date.now() })
            );
          } catch {}
        };
        writeHeartbeat();
        if (ringHeartbeatTimerRef.current !== null) {
          window.clearInterval(ringHeartbeatTimerRef.current);
        }
        ringHeartbeatTimerRef.current = window.setInterval(writeHeartbeat, 1500);

        // Start ringtone ONLY on the lock-owning tab
        toneRef.current.startRingtone();

        // Fire desktop notification (requireInteraction: true) ONLY on the lock-owning tab when tab is hidden
        if (typeof document !== 'undefined' && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
          try {
            if (desktopNotifRef.current) {
              try { desktopNotifRef.current.close(); } catch {}
              desktopNotifRef.current = null;
            }
            const prevGlobal = (window as any).__AVERIA_DESKTOP_NOTIF__ as Notification | null | undefined;
            if (prevGlobal) {
              try { prevGlobal.close(); } catch {}
              (window as any).__AVERIA_DESKTOP_NOTIF__ = null;
            }
            const notifTitle = groupName ? `${peer.name} · ${groupName}` : peer.name;
            const n = new Notification(notifTitle, {
              body: `Incoming ${isGroup ? 'Group ' : ''}${incomingType === 'video' ? 'Video' : 'Voice'} Call…`,
              tag: `averia-call-${row.id}`,
              renotify: true,
              requireInteraction: true,
              icon: peer.avatar || '/averia-logo.png',
            } as NotificationOptions);
            n.onclick = () => {
              try { window.focus(); } catch {}
              try { n.close(); } catch {}
              desktopNotifRef.current = null;
              (window as any).__AVERIA_DESKTOP_NOTIF__ = null;
            };
            desktopNotifRef.current = n;
            (window as any).__AVERIA_DESKTOP_NOTIF__ = n;
          } catch {}
        }
      };

      if (typeof navigator !== 'undefined' && navigator.locks?.request) {
        try {
          await navigator.locks.request(RING_LOCK_NAME, { ifAvailable: true }, async (lock) => {
            if (!lock) {
              ringLeaderSessionRef.current = row.id;
              return;
            }
            executeAsLeader();
            await new Promise<void>((resolve) => {
              releaseRingLockRef.current = resolve;
            });
          });
        } catch {
          // Fallback to localStorage check if Web Locks throws
          executeAsLeader();
        }
      } else {
        executeAsLeader();
      }
    };

    void tryAcquireAndRing();
  }, [broadcastTabSync, resolveCallerProfile, user]);

  const startCall = useCallback(async (
    peer: CallPeer,
    callType: 'audio' | 'video',
    threadId: string,
    opts?: { isGroup?: boolean; groupName?: string },
  ) => {
    if (!user) return;
    if (isTableUnavailableForSession('call_sessions')) {
      toast.error('Calling backend requires applying the latest Supabase migration.');
      return;
    }
    cleanupMedia();
    callStartedAtRef.current = new Date().toISOString();
    if (peer.userId) {
      knownProfilesRef.current.set(peer.userId.trim().toLowerCase(), {
        name: peer.name,
        avatar: peer.avatar ?? null,
      });
    }

    try {
      const tempId = crypto.randomUUID();
      activeCallIdRef.current = tempId;
      try { (window as any)?.AveriaNativeCall?.requestCallAudioFocus?.(); } catch {}

      const payloadRow = {
        id: tempId,
        thread_id: threadId,
        caller_id: user.id,
        callee_id: peer.userId,
        call_type: callType,
        status: 'ringing',
      };

      const { data: sessionRow, error } = await sb
        .from('call_sessions')
        .insert(payloadRow)
        .select()
        .single();

      if (error) {
        if (markTableUnavailableIf404('call_sessions', error)) {
          toast.error('Calling requires running the master Supabase migration first.');
        } else {
          toast.error(error.message || 'Could not initiate call');
        }
        cleanupMedia();
        return;
      }

      signalChRef.current?.send({
        type: 'broadcast',
        event: 'incoming_call',
        payload: {
          ...(sessionRow ?? payloadRow),
          is_group: Boolean(opts?.isGroup),
          group_name: opts?.groupName ?? '',
        },
      });

      setCall({
        sessionId: sessionRow.id,
        threadId,
        peer,
        callType,
        direction: 'outgoing',
        status: 'ringing',
        isGroup: Boolean(opts?.isGroup),
        groupName: opts?.groupName,
      });

      void pushUserNotification({
        userId: peer.userId,
        type: 'call',
        title: `Incoming ${callType} call`,
        body: 'Tap to return to chat and answer.',
        actionUrl: '/chat',
      });
      void logUserActivity({
        userId: user.id,
        category: 'call',
        action: 'call_started',
        summary: `Started ${callType} call with ${peer.name}`,
      });
    } catch (err: any) {
      cleanupMedia();
      toast.error(err?.message || 'Could not start call');
    }
  }, [cleanupMedia, user]);

  const acceptCall = useCallback(async () => {
    const active = callRef.current;
    if (!active || !user) return;
    stopTonesAndTimers();
    dismissNativeAndDesktopNotifications();
    broadcastTabSync('accepted', active.sessionId);
    void clearCallNotifications();

    try {
      await sb
        .from('call_sessions')
        .update({ status: 'active' })
        .eq('id', active.sessionId);

      signalChRef.current?.send({
        type: 'broadcast',
        event: 'call_accepted',
        payload: { sessionId: active.sessionId },
      });

      setCall((prev) => (prev ? { ...prev, status: 'active' } : prev));
      await connectLiveKitRoom(active.sessionId, active.callType);
    } catch (err: any) {
      toast.error(err?.message || 'Could not establish call');
      await endCall('declined');
    }
  }, [broadcastTabSync, clearCallNotifications, connectLiveKitRoom, dismissNativeAndDesktopNotifications, endCall, stopTonesAndTimers, user]);

  const inviteParticipant = useCallback(async (profile: ChatProfile) => {
    const active = callRef.current;
    if (!active || !user || !profile.user_id) return;
    const peerName = profile.display_name || profile.full_name || 'Averia User';
    const normId = profile.user_id.trim().toLowerCase();
    knownProfilesRef.current.set(normId, {
      name: peerName,
      avatar: profile.avatar_url ?? null,
    });

    setCall((prev) => (prev && !prev.isGroup ? { ...prev, isGroup: true } : prev));
    setRingingInvites((prev) =>
      prev.some((r) => r.userId.trim().toLowerCase() === normId)
        ? prev
        : [...prev, { userId: profile.user_id, name: peerName }]
    );
    window.setTimeout(() => {
      setRingingInvites((prev) => prev.filter((r) => r.userId.trim().toLowerCase() !== normId));
    }, 45000);

    if (!isTableUnavailableForSession('call_participants')) {
      const { error } = await sb.from('call_participants').upsert({
        session_id: active.sessionId,
        user_id: profile.user_id,
        status: 'ringing',
      });
      if (error) markTableUnavailableIf404('call_participants', error);
    }

    // Keep DB call_sessions.call_type synced with the active call's exact callType (e.g. upgraded/video call)
    if (active.callType === 'video' && !isTableUnavailableForSession('call_sessions')) {
      void sb.from('call_sessions').update({ call_type: 'video' }).eq('id', active.sessionId);
    }

    signalChRef.current?.send({
      type: 'broadcast',
      event: 'incoming_call',
      payload: {
        id: active.sessionId,
        thread_id: active.threadId,
        caller_id: user.id,
        callee_id: profile.user_id,
        call_type: active.callType,
        status: 'ringing',
        is_group: true,
        group_name: active.groupName || active.peer.name,
      },
    });

    // High-priority FCM push via the same send-call-push edge function used by 1-on-1 calls
    void supabase.functions.invoke('send-call-push', {
      body: {
        id: active.sessionId,
        session_id: active.sessionId,
        thread_id: active.threadId,
        caller_id: user.id,
        callee_id: profile.user_id,
        call_type: active.callType,
        status: 'ringing',
        is_group: true,
        group_name: active.groupName || active.peer.name,
      },
    });

    void pushUserNotification({
      userId: profile.user_id,
      type: 'call',
      title: `Conference ${active.callType} call`,
      body: `You were invited to join ${active.groupName || active.peer.name}`,
      actionUrl: '/chat',
    });

    toast.success(`Invited ${peerName} to the call`);
  }, [user]);

  const startGroupCall = useCallback(async (peers: CallPeer[], callType: 'audio' | 'video', threadId: string, groupName: string) => {
    if (!user || peers.length === 0) return;
    peers.forEach((p) => {
      if (p.userId) {
        knownProfilesRef.current.set(p.userId.trim().toLowerCase(), {
          name: p.name,
          avatar: p.avatar ?? null,
        });
      }
    });

    const primary = peers[0];
    await startCall(
      { userId: primary.userId, name: primary.name, avatar: primary.avatar, averiaId: primary.averiaId ?? null },
      callType,
      threadId,
      { isGroup: true, groupName }
    );

    const sessionId = activeCallIdRef.current || crypto.randomUUID();
    upsertGroupCallHistory(user.id, {
      id: sessionId,
      threadId,
      groupId: threadId,
      groupName,
      callerId: user.id,
      callType,
      status: 'ringing',
      direction: 'outgoing',
      participantCount: peers.length + 1,
      participantIds: peers.map((p) => p.userId),
      startedAt: new Date().toISOString(),
    });
    setRingingInvites(peers.map((p) => ({ userId: p.userId, name: p.name })));
    window.setTimeout(() => {
      setRingingInvites([]);
    }, 45000);

    const others = peers.slice(1);
    for (const p of others) {
      signalChRef.current?.send({
        type: 'broadcast',
        event: 'incoming_call',
        payload: {
          id: sessionId,
          thread_id: threadId,
          caller_id: user.id,
          callee_id: p.userId,
          call_type: callType,
          status: 'ringing',
          is_group: true,
          group_name: groupName,
        },
      });
      void supabase.functions.invoke('send-call-push', {
        body: {
          id: sessionId,
          session_id: sessionId,
          thread_id: threadId,
          caller_id: user.id,
          callee_id: p.userId,
          call_type: callType,
          status: 'ringing',
          is_group: true,
          group_name: groupName,
        },
      });
      void pushUserNotification({
        userId: p.userId,
        type: 'call',
        title: `Group ${callType} call: ${groupName}`,
        body: 'Tap to join the call.',
        actionUrl: '/chat',
      });
    }
  }, [startCall, user]);

  const resumeFromHold = useCallback(() => {
    const room = roomRef.current;
    if (room) {
      void room.localParticipant.setMicrophoneEnabled(!mutedRef.current);
      if (callRef.current?.callType === 'video') {
        void room.localParticipant.setCameraEnabled(!camOffRef.current);
      }
    }
    try { (window as any)?.AveriaNativeCall?.requestCallAudioFocus?.(); } catch {}
    setCall((prev) => (prev ? { ...prev, status: 'active' } : prev));
  }, []);

  // ---- Effects (all callbacks already declared above -> ZERO TDZ risk) ----
  // Single-tab ringtone & popup lock via BroadcastChannel('averia-call-sync')
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const bc = new BroadcastChannel('averia-call-sync');
    tabChannelRef.current = bc;
    bc.onmessage = (event) => {
      const msg = event.data;
      if (!msg || msg.tabId === TAB_ID) return;
      if (msg.action === 'claim_ring' && msg.sessionId) {
        // Another tab claimed ringing first — silence this tab
        ringLeaderSessionRef.current = msg.sessionId;
        dismissNativeAndDesktopNotifications();
      } else if (msg.action === 'accepted' || msg.action === 'declined' || msg.action === 'ended') {
        dismissNativeAndDesktopNotifications();
        if (callRef.current?.sessionId === msg.sessionId && callRef.current?.status === 'ringing') {
          cleanupMedia();
          setCall(null);
        }
      }
    };
    return () => {
      try { bc.close(); } catch {}
      tabChannelRef.current = null;
    };
  }, [cleanupMedia, dismissNativeAndDesktopNotifications]);

  useEffect(() => {
    callRef.current = call;
    activeCallIdRef.current = call?.sessionId ?? null;
    if (!call) {
      dismissNativeAndDesktopNotifications();
    } else if (call.status === 'active') {
      dismissNativeAndDesktopNotifications();
    }
  }, [call, dismissNativeAndDesktopNotifications]);

  useEffect(() => {
    const onNativeScreenShare = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      const status = detail?.status;
      if (status === 'started') {
        isScreenSharingRef.current = true;
        setSharing(true);
        if (activeCallIdRef.current) {
          signalChRef.current?.send({
            type: 'broadcast',
            event: 'screen_share_state',
            payload: { sessionId: activeCallIdRef.current, sharing: true },
          });
        }
        toast.success('Screen sharing started');
      } else if (status === 'cancelled') {
        isScreenSharingRef.current = false;
        setSharing(false);
        toast.info('Screen share cancelled');
      } else if (status === 'error') {
        isScreenSharingRef.current = false;
        setSharing(false);
        toast.error(detail?.error || 'Screen sharing failed');
      } else if (status === 'stopped') {
        isScreenSharingRef.current = false;
        setSharing(false);
        if (activeCallIdRef.current) {
          signalChRef.current?.send({
            type: 'broadcast',
            event: 'screen_share_state',
            payload: { sessionId: activeCallIdRef.current, sharing: false },
          });
        }
      }
    };
    window.addEventListener('averia:native-screen-share', onNativeScreenShare);
    return () => window.removeEventListener('averia:native-screen-share', onNativeScreenShare);
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    const bridge = (window as any)?.AveriaNativeCall;
    if (bridge?.setSupabaseCredentials) {
      try {
        const url = import.meta.env.VITE_SUPABASE_URL || '';
        const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || '';
        bridge.setSupabaseCredentials(url, anonKey, session?.access_token || '');
      } catch {}
    }
  }, [session?.access_token]);

  useEffect(() => {
    if (!user?.id) return;
    void registerNativePushToken(user.id);
    if (typeof window !== 'undefined' && !(window as any)?.Capacitor?.isNativePlatform?.()) {
      if ('Notification' in window && Notification.permission === 'default') {
        try { void Notification.requestPermission().catch(() => {}); } catch {}
      }
    }
  }, [user?.id]);

  useEffect(() => {
    emitSmartChromeOverlay(Boolean(call && !minimized));
    return () => {
      if (call) emitSmartChromeOverlay(false);
    };
  }, [call, minimized]);

  // Call duration timer ONLY (no auto-end on brief disconnects or visibilitychange)
  useEffect(() => {
    if (!call || call.status !== 'active') {
      if (!call) setDuration(0);
      return;
    }
    stopTonesAndTimers();
    const durationId = window.setInterval(() => setDuration((d) => d + 1), 1000);
    return () => window.clearInterval(durationId);
  }, [call?.sessionId, call?.status, stopTonesAndTimers]);

  // Ringing / Ringback tones + 45s auto-miss timeout (ONLY while ringing)
  useEffect(() => {
    if (!call || call.status !== 'ringing') {
      toneRef.current.stop();
      if (missTimerRef.current !== null) {
        window.clearTimeout(missTimerRef.current);
        missTimerRef.current = null;
      }
      return;
    }
    if (call.direction === 'incoming') {
      // Ringtone is started strictly by the Web Locks winner inside handleIncomingCallPayload
      if (hasRingLockRef.current && ringLeaderSessionRef.current === call.sessionId) {
        toneRef.current.startRingtone();
      }
    } else {
      toneRef.current.startRingback();
    }

    missTimerRef.current = window.setTimeout(() => {
      if (callRef.current?.status === 'ringing') {
        toast.info('No answer — Call unavailable');
        void endCall('missed');
      }
    }, 45000);

    return () => {
      toneRef.current.stop();
      if (missTimerRef.current !== null) {
        window.clearTimeout(missTimerRef.current);
        missTimerRef.current = null;
      }
    };
  }, [call?.sessionId, call?.status, call?.direction, endCall]);

  // Mark call_sessions.status = 'ended' on tab close / refresh using keepalive fetch
  useEffect(() => {
    const notifyUnload = () => {
      const sid = activeCallIdRef.current;
      if (!sid) return;
      signalChRef.current?.send({
        type: 'broadcast',
        event: 'call_ended',
        payload: { sessionId: sid, reason: 'ended' },
      });
      const url = import.meta.env.VITE_SUPABASE_URL;
      const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;
      if (!url || !anonKey) return;
      try {
        void fetch(`${url.replace(/\/+$/, '')}/rest/v1/call_sessions?id=eq.${sid}`, {
          method: 'PATCH',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            apikey: anonKey,
            Authorization: `Bearer ${accessTokenRef.current || anonKey}`,
            Prefer: 'return=minimal',
          },
          body: JSON.stringify({ status: 'ended', ended_at: new Date().toISOString() }),
        });
      } catch {}
    };
    window.addEventListener('beforeunload', notifyUnload);
    window.addEventListener('pagehide', notifyUnload);
    return () => {
      window.removeEventListener('beforeunload', notifyUnload);
      window.removeEventListener('pagehide', notifyUnload);
    };
  }, []);

  // Only trigger Hold UI on an actual second GSM cellular call (native Android platform only)
  useEffect(() => {
    const isNative = Boolean((window as any)?.Capacitor?.isNativePlatform?.());
    if (!isNative) return;
    const onFocus = (e: Event) => {
      const state = (e as CustomEvent)?.detail?.state;
      if (!callRef.current || callRef.current.status !== 'active') return;
      if (state === 'lost') {
        const room = roomRef.current;
        if (room) {
          void room.localParticipant.setMicrophoneEnabled(false);
          void room.localParticipant.setCameraEnabled(false);
        }
        setCall((prev) => (prev ? { ...prev, status: 'on_hold' } : prev));
        toast.info('Call on Hold (cellular call active)');
      }
    };
    window.addEventListener('averia:audio-focus', onFocus);
    return () => window.removeEventListener('averia:audio-focus', onFocus);
  }, []);

  // Realtime signaling via Supabase (ring, accept, decline, end, whiteboard, reactions, metadata)
  useEffect(() => {
    if (!user || isTableUnavailableForSession('call_sessions')) return;

    const signalCh = supabase
      .channel('averia-call-signal', { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'incoming_call' }, ({ payload }: any) => {
        void handleIncomingCallPayload(payload);
      })
      .on('broadcast', { event: 'call_accepted' }, ({ payload }: any) => {
        const active = callRef.current;
        if (!active || !payload?.sessionId || payload.sessionId !== active.sessionId) return;
        if (active.direction === 'outgoing') {
          stopTonesAndTimers();
          dismissNativeAndDesktopNotifications();
          setCall((prev) => (prev ? { ...prev, status: 'active' } : prev));
          void connectLiveKitRoom(active.sessionId, active.callType);
        }
      })
      .on('broadcast', { event: 'whiteboard_stroke' }, ({ payload }: any) => {
        if (payload?.sessionId === activeCallIdRef.current && payload?.segment) {
          setWhiteboardOpen(true);
          if (payload.presenterName) setWhiteboardPresenter(String(payload.presenterName));
          setRemoteStroke(payload.segment as StrokeSegment);
        }
      })
      .on('broadcast', { event: 'whiteboard_clear' }, ({ payload }: any) => {
        if (payload?.sessionId === activeCallIdRef.current) {
          setRemoteClearTick((t) => t + 1);
        }
      })
      .on('broadcast', { event: 'whiteboard_open' }, ({ payload }: any) => {
        if (payload?.sessionId === activeCallIdRef.current) {
          setWhiteboardOpen(Boolean(payload.open));
          if (payload.presenterName) setWhiteboardPresenter(String(payload.presenterName));
        }
      })
      .on('broadcast', { event: 'code_canvas_update' }, ({ payload }: any) => {
        if (payload?.sessionId === activeCallIdRef.current && typeof payload.code === 'string') {
          setWhiteboardOpen(true);
          setWhiteboardTab('code');
          if (payload.presenterName) setWhiteboardPresenter(String(payload.presenterName));
          setCodeCanvasContent(payload.code);
        }
      })
      .on('broadcast', { event: 'rec_status' }, ({ payload }: any) => {
        if (payload?.sessionId === activeCallIdRef.current) {
          setPeerRecording(Boolean(payload.recording));
        }
      })
      .on('broadcast', { event: 'screen_share_state' }, ({ payload }: any) => {
        if (payload?.sessionId === activeCallIdRef.current) {
          setIsRemoteScreenSharing(Boolean(payload.sharing));
        }
      })
      .on('broadcast', { event: 'call_reaction' }, ({ payload }: any) => {
        if (payload?.sessionId === activeCallIdRef.current && payload?.emoji) {
          const rid = `${Date.now()}-${Math.random()}`;
          const left = 18 + Math.floor(Math.random() * 64);
          setFloatingReactions((prev) => [...prev, { id: rid, emoji: String(payload.emoji), left }]);
          window.setTimeout(() => {
            setFloatingReactions((prev) => prev.filter((r) => r.id !== rid));
          }, 2200);
        }
      })
      .on('broadcast', { event: 'call_ended' }, ({ payload }: any) => {
        if (!payload?.sessionId || payload.sessionId !== activeCallIdRef.current) return;
        const reason = payload.reason || 'ended';
        cleanupMedia(reason === 'busy' || reason === 'missed');
        setCall(null);
        void clearCallNotifications();
        returnToPreviousTaskIfNeeded();
        if (reason === 'busy') {
          toneRef.current.playBusyTone();
          toast.info('User is busy on another call');
        } else if (reason === 'declined') {
          toast.info('Call declined');
        } else if (reason === 'missed') {
          toneRef.current.playUnavailableTone();
          toast.info('Call unavailable');
        } else {
          toast.info('Call Ended');
        }
      })
      .subscribe();
    signalChRef.current = signalCh;

    const dbCh = supabase
      .channel(`calls-${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'call_sessions', filter: `callee_id=eq.${user.id}` },
        (payload) => { void handleIncomingCallPayload(payload.new); }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'call_sessions' },
        (payload) => {
          const row = payload.new as any;
          const active = callRef.current;
          if (!active || !row || row.id !== active.sessionId) return;

          if (['ended', 'declined', 'missed', 'busy'].includes(row.status)) {
            cleanupMedia(row.status === 'busy' || row.status === 'missed');
            setCall(null);
            void clearCallNotifications();
            returnToPreviousTaskIfNeeded();
            if (row.status === 'busy') {
              toneRef.current.playBusyTone();
              toast.info('User is busy on another call');
            } else if (row.status === 'declined') {
              toast.info('Call declined');
            } else {
              toast.info('Call Ended');
            }
            return;
          }

          if (row.status === 'active' && active.direction === 'outgoing') {
            stopTonesAndTimers();
            dismissNativeAndDesktopNotifications();
            setCall((prev) => (prev ? { ...prev, status: 'active' } : prev));
            void connectLiveKitRoom(active.sessionId, active.callType);
          }
        }
      )
      .subscribe();

    return () => {
      signalChRef.current = null;
      supabase.removeChannel(signalCh);
      supabase.removeChannel(dbCh);
    };
  }, [
    user?.id,
    cleanupMedia,
    clearCallNotifications,
    connectLiveKitRoom,
    dismissNativeAndDesktopNotifications,
    handleIncomingCallPayload,
    returnToPreviousTaskIfNeeded,
    stopTonesAndTimers,
  ]);

  // Consume persisted native Android Green ANSWER / Open intent reliably after auth is ready
  useEffect(() => {
    if (!user) return;
    const processNativeAction = async (detail: any) => {
      if (!detail || !detail.session_id) return;
      try { (window as any)?.AveriaNativeCall?.clearPendingCallAction?.(); } catch {}
      (window as any).__AVERIA_PENDING_CALL_ACTION__ = null;

      const sessionId = String(detail.session_id);
      if (detail.action === 'decline') {
        if (activeCallIdRef.current === sessionId) {
          await endCall('declined');
        }
        return;
      }

      const { data: sessionRow } = await sb
        .from('call_sessions')
        .select('*')
        .eq('id', sessionId)
        .maybeSingle();

      if (!sessionRow || ['ended', 'declined', 'missed', 'busy'].includes(sessionRow.status)) {
        setIsDirectCallPending(false);
        openedFromCallNotificationRef.current = false;
        try { (window as any).__AVERIA_DIRECT_CALL__ = null; } catch {}
        dismissNativeAndDesktopNotifications();
        return;
      }

      openedFromCallNotificationRef.current = true;
      activeCallIdRef.current = sessionRow.id;
      const peer = await resolveCallerProfile(sessionRow.caller_id || detail.caller_id || '');
      const resolvedCallType: 'audio' | 'video' =
        detail.call_type === 'video' || sessionRow.call_type === 'video' ? 'video' : 'audio';
      const isGroupFromDetail = Boolean(detail.is_group === true || detail.is_group === 'true' || sessionRow.is_group);
      const groupNameFromDetail =
        typeof detail.group_name === 'string' && detail.group_name
          ? detail.group_name
          : typeof sessionRow.group_name === 'string' && sessionRow.group_name
            ? sessionRow.group_name
            : undefined;
      const nextState: ActiveCallState = {
        sessionId: sessionRow.id,
        threadId: sessionRow.thread_id || detail.thread_id || '',
        peer: groupNameFromDetail ? { ...peer, name: groupNameFromDetail } : peer,
        callType: resolvedCallType,
        direction: 'incoming',
        status: 'ringing',
        isGroup: isGroupFromDetail,
        groupName: groupNameFromDetail,
      };
      callRef.current = nextState;
      setCall(nextState);

      if (detail.action === 'accept') {
        setTimeout(() => {
          void acceptCall();
        }, 120);
      }
    };

    const onNative = (e: Event) => {
      void processNativeAction((e as CustomEvent).detail);
    };

    window.addEventListener('averia:native-call-action', onNative);

    if (!pendingNativeConsumedRef.current) {
      pendingNativeConsumedRef.current = true;
      try {
        const raw = (window as any)?.AveriaNativeCall?.consumePendingCallAction?.();
        if (raw && typeof raw === 'string') {
          void processNativeAction(JSON.parse(raw));
        } else if ((window as any).__AVERIA_PENDING_CALL_ACTION__) {
          void processNativeAction((window as any).__AVERIA_PENDING_CALL_ACTION__);
        } else {
          const params = new URLSearchParams(window.location.search);
          const urlAction = params.get('callAction');
          const urlSessionId = params.get('sessionId');
          if (urlAction === 'answer' && urlSessionId) {
            void processNativeAction({ action: 'accept', session_id: urlSessionId });
          }
        }
      } catch {}
    }

    return () => {
      window.removeEventListener('averia:native-call-action', onNative);
    };
  }, [user, endCall, resolveCallerProfile, acceptCall, dismissNativeAndDesktopNotifications]);

  // Optional live captions via Web Speech API (OFF by default)
  useEffect(() => {
    if (!captionsOn || !call || call.status !== 'active') {
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch {}
        recognitionRef.current = null;
      }
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      toast.info('Live captions not supported on this browser');
      setCaptionsOn(false);
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.onresult = (event: any) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const textChunk = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            transcriptLinesRef.current.push(textChunk.trim());
          } else {
            interim += textChunk;
          }
        }
        setLiveCaption(interim || transcriptLinesRef.current[transcriptLinesRef.current.length - 1] || '');
      };
      rec.start();
      recognitionRef.current = rec;
    } catch {
      setCaptionsOn(false);
    }
    return () => {
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch {}
        recognitionRef.current = null;
      }
    };
  }, [captionsOn, call?.sessionId, call?.status]);

  // ---- Control Dock Handlers (wired directly to LiveKit Room) ----
  const sendReaction = (emoji: string) => {
    setReactionsOpen(false);
    const rid = `${Date.now()}-${Math.random()}`;
    const left = 18 + Math.floor(Math.random() * 64);
    setFloatingReactions((prev) => [...prev, { id: rid, emoji, left }]);
    window.setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((r) => r.id !== rid));
    }, 2200);
    if (activeCallIdRef.current) {
      signalChRef.current?.send({
        type: 'broadcast',
        event: 'call_reaction',
        payload: { sessionId: activeCallIdRef.current, emoji },
      });
    }
  };

  const toggleRecording = () => {
    const active = callRef.current;
    if (!active) return;

    if (recording) {
      try { recorderRef.current?.stop(); } catch {}
      setRecording(false);
      signalChRef.current?.send({
        type: 'broadcast',
        event: 'rec_status',
        payload: { sessionId: active.sessionId, recording: false },
      });
      return;
    }

    const remoteSrc = (remoteVideoRef.current?.srcObject as MediaStream | null) || (remoteAudioRef.current?.srcObject as MediaStream | null);
    const localSrc = localVideoRef.current?.srcObject as MediaStream | null;
    const stream = remoteSrc?.getTracks().length ? remoteSrc : localSrc;
    if (!stream || typeof MediaRecorder === 'undefined') {
      toast.error('Recording unavailable on this device');
      return;
    }
    try {
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? 'video/webm;codecs=vp8,opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const mr = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recordedChunksRef.current = [];
      recordingStartedAtRef.current = Date.now();
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      mr.onstop = async () => {
        const type = mr.mimeType || 'audio/webm';
        const blob = new Blob(recordedChunksRef.current, { type });
        const durationSec = Math.max(1, Math.round((Date.now() - recordingStartedAtRef.current) / 1000));
        if (blob.size > 0) {
          try {
            await saveCallRecording({
              id: crypto.randomUUID(),
              peerName: active.peer.name,
              callType: active.callType,
              durationSec,
              createdAt: new Date().toISOString(),
              mimeType: type,
              sizeBytes: blob.size,
              blob,
            });
            toast.success('Recording saved to Settings → Calls & Media Quality');
          } catch {
            toast.error('Could not save recording locally');
          }
        }
      };
      mr.start(1000);
      recorderRef.current = mr;
      setRecording(true);
      signalChRef.current?.send({
        type: 'broadcast',
        event: 'rec_status',
        payload: { sessionId: active.sessionId, recording: true },
      });
      toast.info('Recording started');
    } catch {
      toast.error('Failed to start recording');
    }
  };

  const toggleDataSaver = async () => {
    const next = !dataSaver;
    setDataSaver(next);
    const room = roomRef.current;
    if (room) {
      try {
        await room.localParticipant.setCameraEnabled(!next && !camOffRef.current);
      } catch {}
    }
    toast.info(next ? 'Data Saver Audio enabled' : 'HD Video restored');
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {}
  };

  const toggleMute = async () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    mutedRef.current = nextMuted;
    const room = roomRef.current;
    if (room) {
      try {
        await room.localParticipant.setMicrophoneEnabled(!nextMuted);
      } catch {}
    }
  };

  const toggleSpeaker = () => {
    const next = !speakerMuted;
    setSpeakerMuted(next);
    speakerMutedRef.current = next;
    if (remoteAudioRef.current) remoteAudioRef.current.muted = next;
  };

  const toggleCam = async () => {
    const nextCamOff = !camOff;
    setCamOff(nextCamOff);
    camOffRef.current = nextCamOff;
    const room = roomRef.current;
    if (room) {
      try {
        await room.localParticipant.setCameraEnabled(!nextCamOff);
      } catch {}
    }
  };

  const stopScreenShare = async () => {
    const room = roomRef.current;
    isScreenSharingRef.current = false;
    setSharing(false);
    if (room) {
      try { await room.localParticipant.setScreenShareEnabled(false); } catch {}
    }
    try { (window as any)?.AveriaNativeCall?.stopScreenShare?.(); } catch {}
    if (activeCallIdRef.current) {
      signalChRef.current?.send({
        type: 'broadcast',
        event: 'screen_share_state',
        payload: { sessionId: activeCallIdRef.current, sharing: false },
      });
    }
  };

  const toggleScreenShare = async () => {
    const room = roomRef.current;

    const canGetDisplayMedia =
      typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';

    if (!canGetDisplayMedia) {
      if (sharing) {
        toast.info('Tap "Stop sharing" in the stage header to end screen share');
        return;
      }
      const nativeBridge = (window as any)?.AveriaNativeCall;
      if (nativeBridge?.startScreenShare) {
        try {
          nativeBridge.startScreenShare();
        } catch {
          toast.error('Screen share cancelled');
        }
      } else {
        toast.info('Screen sharing is not supported on this device');
      }
      return;
    }

    if (!room) return;
    try {
      // If already sharing, allow switching the shared tab/window without accidentally stopping
      if (sharing) {
        try { await room.localParticipant.setScreenShareEnabled(false); } catch {}
      }
      const pub = await room.localParticipant.setScreenShareEnabled(true);
      const track = pub?.track?.mediaStreamTrack;
      if (!pub || !track || track.readyState !== 'live') {
        console.error('[LiveKit ScreenShare] Published screen share publication missing live video track', pub);
        isScreenSharingRef.current = false;
        setSharing(false);
        toast.error('Screen share failed to capture video frames');
        return;
      }
      isScreenSharingRef.current = true;
      setSharing(true);
      if (activeCallIdRef.current) {
        signalChRef.current?.send({
          type: 'broadcast',
          event: 'screen_share_state',
          payload: { sessionId: activeCallIdRef.current, sharing: true },
        });
      }
    } catch (err) {
      console.error('[LiveKit ScreenShare] Failed to enable screen share:', err);
      if (!room.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track) {
        isScreenSharingRef.current = false;
        setSharing(false);
      }
      toast.error('Screen share failed or cancelled');
    }
  };

  const activeScreenShare =
    screenShares.find((s) => s.id === activeScreenShareId) ?? screenShares[0] ?? null;

  // Attach selected active screen share track cleanly to stage <video>
  useEffect(() => {
    const el = screenShareVideoRef.current;
    const track = activeScreenShare?.track;
    if (!el || !track) return;
    try {
      track.attach(el);
      el.muted = true;
      el.play?.().catch(() => {});
    } catch {}
    return () => {
      try { track.detach(el); } catch {}
    };
  }, [activeScreenShare?.id, activeScreenShare?.track]);

  // Companion Chrome Extension ("Averia Screen Annotator") bridge listener
  useEffect(() => {
    const localPresenterName =
      (user?.user_metadata?.display_name as string) ||
      (user?.user_metadata?.full_name as string) ||
      user?.email?.split('@')[0] ||
      'Presenter';

    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.source !== 'averia-screen-annotator') return;
      const sid = activeCallIdRef.current;

      if (data.type === 'ping') {
        window.postMessage(
          {
            source: 'averia-call-host',
            type: 'status',
            active: Boolean(sid),
            sessionId: sid || null,
          },
          '*'
        );
        return;
      }

      if (!sid) return;

      if (data.type === 'stroke' && data.segment) {
        setWhiteboardOpen(true);
        setWhiteboardPresenter('You');
        setRemoteStroke(data.segment as StrokeSegment);
        signalChRef.current?.send({
          type: 'broadcast',
          event: 'whiteboard_stroke',
          payload: { sessionId: sid, segment: data.segment, presenterName: localPresenterName },
        });
      } else if (data.type === 'clear') {
        setRemoteClearTick((t) => t + 1);
        signalChRef.current?.send({
          type: 'broadcast',
          event: 'whiteboard_clear',
          payload: { sessionId: sid },
        });
      } else if (data.type === 'open') {
        setWhiteboardOpen(true);
        setWhiteboardPresenter('You');
        signalChRef.current?.send({
          type: 'broadcast',
          event: 'whiteboard_open',
          payload: { sessionId: sid, open: true, presenterName: localPresenterName },
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [user]);

  const isActiveCall = Boolean(call && !minimized && call.status === 'active');
  const isStageMode = Boolean(isActiveCall && (screenShares.length > 0 || isRemoteScreenSharing || sharing || whiteboardOpen));
  const isMultiParticipantGrid = Boolean(
    isActiveCall &&
      !isStageMode &&
      (liveParticipants.length > 2 || Boolean(pinnedUserId) || (call?.isGroup && liveParticipants.length >= 2))
  );
  const showActiveVideo = Boolean(isActiveCall && call?.callType === 'video' && !isStageMode && !isMultiParticipantGrid);
  const showStageOrGridBackdrop = Boolean(isStageMode || isMultiParticipantGrid || showActiveVideo);
  const useContainFit = videoFitMode === 'contain' || (videoFitMode === 'auto' && isRemoteScreenSharing);
  const activeExcludeIds = [
    ...(user?.id ? [user.id] : []),
    ...(call?.peer.userId ? [call.peer.userId] : []),
    ...liveParticipants.map((p) => p.userId),
    ...ringingInvites.map((r) => r.userId),
  ];

  const handleTogglePin = (normId: string) => {
    setPinnedUserId((prev) => (prev === normId ? null : normId));
  };

  const pinnedParticipant = pinnedUserId
    ? liveParticipants.find((p) => p.normalizedId === pinnedUserId) ?? null
    : null;
  const unpinnedParticipants = pinnedParticipant
    ? liveParticipants.filter((p) => p.normalizedId !== pinnedParticipant.normalizedId)
    : liveParticipants;

  const gridColsClass =
    liveParticipants.length <= 1
      ? 'grid-cols-1 max-w-2xl'
      : liveParticipants.length === 2
        ? 'grid-cols-1 sm:grid-cols-2 max-w-4xl'
        : liveParticipants.length <= 4
          ? 'grid-cols-2 max-w-5xl'
          : 'grid-cols-2 md:grid-cols-3 max-w-6xl';

  return (
    <CallContext.Provider
      value={{
        activeCall: call,
        isCallMinimized: minimized,
        isDirectCallPending,
        startCall,
        startGroupCall,
        inviteParticipant,
        endCall,
      }}
    >
      {children}

      <AddParticipantModal
        open={addParticipantOpen}
        onOpenChange={setAddParticipantOpen}
        excludeIds={activeExcludeIds}
        onInvite={inviteParticipant}
      />

      {/* Transparent Annotation Overlay is now rendered directly inside the Stage shared-screen video wrapper */}

      {/* Floating Emoji Reaction Bursts */}
      <div className="pointer-events-none fixed inset-0 z-[170] overflow-hidden">
        {floatingReactions.map((r) => (
          <motion.div
            key={r.id}
            initial={{ opacity: 1, y: '78vh', scale: 0.9 }}
            animate={{ opacity: 0, y: '18vh', scale: 1.5 }}
            transition={{ duration: 2.0, ease: 'easeOut' }}
            style={{ left: `${r.left}%` }}
            className="absolute text-4xl drop-shadow-lg"
          >
            {r.emoji}
          </motion.div>
        ))}
      </div>

      {/* Dedicated permanently mounted remote-only audio element for crystal clear voice */}
      <audio ref={remoteAudioRef} autoPlay playsInline muted={false} className="hidden" />

      {/* Permanently mounted remote & local <video> elements for 1-on-1 video calls */}
      <div
        className={`fixed inset-0 w-screen h-[100dvh] flex items-center justify-center bg-[#07080d] transition-opacity duration-200 ${
          showActiveVideo ? 'opacity-100 z-[161]' : 'opacity-0 pointer-events-none -z-10'
        }`}
      >
        <div
          className={`relative w-full h-full ${
            isStageMode ? 'rounded-2xl border border-white/10' : 'md:max-w-[960px] md:max-h-[70vh] md:rounded-2xl md:shadow-2xl md:border md:border-white/10'
          } overflow-hidden bg-black flex items-center justify-center`}
          style={{ touchAction: isRemoteScreenSharing && !whiteboardOpen ? 'none' : 'auto' }}
          onDoubleClick={() => {
            if (isRemoteScreenSharing && !whiteboardOpen) {
              setZoomScale(1);
              setPanOffset({ x: 0, y: 0 });
            }
          }}
          onWheel={(e) => {
            if (!isRemoteScreenSharing || whiteboardOpen) return;
            e.preventDefault();
            setZoomScale((prev) => {
              const next = Math.min(4, Math.max(1, prev + (e.deltaY < 0 ? 0.2 : -0.2)));
              if (next <= 1.01) setPanOffset({ x: 0, y: 0 });
              return next;
            });
          }}
          onTouchStart={(e) => {
            if (!isRemoteScreenSharing || whiteboardOpen) return;
            if (e.touches.length === 2) {
              const dx = e.touches[0].clientX - e.touches[1].clientX;
              const dy = e.touches[0].clientY - e.touches[1].clientY;
              pinchStartDistRef.current = Math.hypot(dx, dy);
              pinchStartScaleRef.current = zoomScale;
              panStartRef.current = null;
            } else if (e.touches.length === 1) {
              const now = Date.now();
              if (now - lastTapRef.current < 280) {
                setZoomScale(1);
                setPanOffset({ x: 0, y: 0 });
                lastTapRef.current = 0;
                return;
              }
              lastTapRef.current = now;
              if (zoomScale > 1.01) {
                panStartRef.current = {
                  x: e.touches[0].clientX,
                  y: e.touches[0].clientY,
                  origX: panOffset.x,
                  origY: panOffset.y,
                };
              }
            }
          }}
          onTouchMove={(e) => {
            if (!isRemoteScreenSharing || whiteboardOpen) return;
            if (e.touches.length === 2 && pinchStartDistRef.current) {
              e.preventDefault();
              const dx = e.touches[0].clientX - e.touches[1].clientX;
              const dy = e.touches[0].clientY - e.touches[1].clientY;
              const dist = Math.hypot(dx, dy);
              const next = Math.min(4, Math.max(1, pinchStartScaleRef.current * (dist / pinchStartDistRef.current)));
              setZoomScale(next);
              if (next <= 1.01) setPanOffset({ x: 0, y: 0 });
            } else if (e.touches.length === 1 && panStartRef.current && zoomScale > 1.01) {
              e.preventDefault();
              setPanOffset({
                x: panStartRef.current.origX + (e.touches[0].clientX - panStartRef.current.x),
                y: panStartRef.current.origY + (e.touches[0].clientY - panStartRef.current.y),
              });
            }
          }}
          onTouchEnd={() => {
            pinchStartDistRef.current = null;
            panStartRef.current = null;
          }}
          onMouseDown={(e) => {
            if (!isRemoteScreenSharing || whiteboardOpen || zoomScale <= 1.01) return;
            panStartRef.current = {
              x: e.clientX,
              y: e.clientY,
              origX: panOffset.x,
              origY: panOffset.y,
            };
          }}
          onMouseMove={(e) => {
            if (!panStartRef.current || !isRemoteScreenSharing || whiteboardOpen || zoomScale <= 1.01) return;
            setPanOffset({
              x: panStartRef.current.origX + (e.clientX - panStartRef.current.x),
              y: panStartRef.current.origY + (e.clientY - panStartRef.current.y),
            });
          }}
          onMouseUp={() => { panStartRef.current = null; }}
          onMouseLeave={() => { panStartRef.current = null; }}
        >
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted={false}
            controls={false}
            disablePictureInPicture
            poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
            onLoadedMetadata={() => {
              remoteVideoRef.current?.play?.().catch(() => {});
              setHasRemoteVideoFrame(true);
            }}
            onPlaying={() => setHasRemoteVideoFrame(true)}
            {...({ 'webkit-playsinline': 'true' } as any)}
            style={
              zoomScale > 1.01
                ? {
                    transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomScale})`,
                    transformOrigin: 'center center',
                  }
                : undefined
            }
            className={`w-full h-full bg-black transition-opacity duration-200 ${
              useContainFit ? 'object-contain' : 'object-cover md:object-contain'
            } ${
              hasRemoteVideoFrame ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          />
        </div>
      </div>

      <video
        ref={localVideoRef}
        autoPlay
        muted
        playsInline
        controls={false}
        poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
        {...({ 'webkit-playsinline': 'true' } as any)}
        className={`fixed top-16 right-4 md:top-20 md:right-8 w-28 h-40 sm:w-44 sm:h-28 rounded-2xl object-cover shadow-2xl border border-white/25 bg-zinc-950 -scale-x-100 transition-opacity duration-200 ${
          showActiveVideo ? 'opacity-100 z-[163]' : 'opacity-0 pointer-events-none -z-10'
        }`}
      />

      <AnimatePresence>
        {call && minimized && (
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            className="fixed bottom-4 right-4 z-[165] flex items-center gap-3 px-3.5 py-2.5 rounded-2xl bg-[#16171d]/95 border border-white/15 backdrop-blur-xl shadow-2xl"
          >
            <UserAvatar url={call.peer.avatar} name={call.peer.name} size="sm" />
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate max-w-[120px]">{call.peer.name}</p>
              <p className="text-[10px] text-emerald-400 font-mono">
                {call.status === 'on_hold' ? 'On Hold' : call.status === 'active' ? formatDuration(duration) : 'Ringing…'}
              </p>
            </div>
            <Button size="icon" variant="ghost" className="h-8 w-8 rounded-full" onClick={() => void toggleMute()}>
              {muted ? <MicOff className="h-3.5 w-3.5 text-red-400" /> : <Mic className="h-3.5 w-3.5" />}
            </Button>
            <Button size="icon" variant="ghost" className="h-8 w-8 rounded-full" onClick={() => setMinimized(false)}>
              <Maximize2 className="h-3.5 w-3.5" />
            </Button>
            <button
              type="button"
              onClick={() => void endCall('ended')}
              aria-label="End call"
              style={{ backgroundColor: '#ef4444', color: '#ffffff' }}
              className="h-8 w-8 rounded-full flex items-center justify-center shadow-lg active:scale-95 transition"
            >
              <PhoneOff className="h-3.5 w-3.5 text-white" />
            </button>
          </motion.div>
        )}

        {call && !minimized && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={`fixed inset-0 w-screen h-[100dvh] overflow-hidden flex flex-col items-center justify-center ${
              showStageOrGridBackdrop
                ? 'z-[162] bg-transparent pointer-events-none'
                : 'z-[162] bg-gradient-to-br from-[#0f0b1e] via-[#0b0d17] to-[#07080d]'
            }`}
          >
            {!showStageOrGridBackdrop && (
              <>
                <div className="pointer-events-none absolute top-1/4 left-1/4 h-72 w-72 rounded-full bg-purple-600/20 blur-3xl" />
                <div className="pointer-events-none absolute bottom-1/4 right-1/4 h-72 w-72 rounded-full bg-emerald-500/15 blur-3xl" />
              </>
            )}

            {/* STAGE MODE: Screen Share OR Collaborative Canvas active */}
            {isStageMode ? (
              <div className="pointer-events-auto relative z-10 w-full h-full pt-14 pb-36 sm:pb-28 md:pb-24 px-2 sm:px-4 flex flex-col gap-2 bg-[#07080d]/95">
                {/* Stage Header: Clear Presenter Label + Parallel Share Tab Pills + Stop Sharing */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 shrink-0">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse shrink-0" />
                    <span className="text-xs font-medium text-white truncate">
                      {activeScreenShare
                        ? `${activeScreenShare.participantName} is sharing screen`
                        : whiteboardTab === 'code'
                          ? `${whiteboardPresenter || 'You'} is editing Code`
                          : `${whiteboardPresenter || 'You'} is presenting Whiteboard`}
                    </span>
                    {screenShares.length > 1 && (
                      <div className="flex items-center gap-1 flex-wrap">
                        {screenShares.map((sh) => {
                          const isSelected = activeScreenShare?.id === sh.id;
                          return (
                            <button
                              key={sh.id}
                              type="button"
                              data-no-global-motion
                              onClick={() => setActiveScreenShareId(sh.id)}
                              className={`px-2 py-0.5 rounded-full text-[11px] font-medium transition ${
                                isSelected
                                  ? 'bg-cyan-400 text-black'
                                  : 'bg-white/10 text-white/80 hover:bg-white/20'
                              }`}
                            >
                              {sh.isLocal ? 'Your Screen' : sh.participantName}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  {sharing && (
                    <button
                      type="button"
                      data-no-global-motion
                      onClick={() => void stopScreenShare()}
                      className="px-2.5 py-1 rounded-full bg-red-500/90 hover:bg-red-500 text-white text-[11px] font-semibold shrink-0 transition"
                    >
                      Stop sharing
                    </button>
                  )}
                </div>

                {/* Main Stage + Participant Rail/Strip */}
                <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-2.5 md:gap-3">
                  <div className="flex-1 min-w-0 min-h-0 h-full flex items-center justify-center">
                    {activeScreenShare ? (
                      <div className="relative max-w-full max-h-full aspect-video w-full h-full flex items-center justify-center bg-black rounded-2xl overflow-hidden border border-white/10 shadow-2xl">
                        <video
                          ref={screenShareVideoRef}
                          autoPlay
                          playsInline
                          muted
                          controls={false}
                          disablePictureInPicture
                          {...({ 'webkit-playsinline': 'true' } as any)}
                          className="w-full h-full object-contain bg-black"
                        />
                        {whiteboardOpen && (
                          <CallWhiteboardOverlay
                            open
                            overVideo
                            initialTab={whiteboardTab}
                            onTabChange={setWhiteboardTab}
                            onClose={() => setWhiteboardOpen(false)}
                            remoteStroke={remoteStroke}
                            remoteClearTick={remoteClearTick}
                            codeContent={codeCanvasContent}
                            onCodeChange={(next) => {
                              setCodeCanvasContent(next);
                              setWhiteboardPresenter('You');
                              if (activeCallIdRef.current) {
                                signalChRef.current?.send({
                                  type: 'broadcast',
                                  event: 'code_canvas_update',
                                  payload: {
                                    sessionId: activeCallIdRef.current,
                                    code: next,
                                    presenterName:
                                      (user?.user_metadata?.display_name as string) ||
                                      (user?.user_metadata?.full_name as string) ||
                                      'Participant',
                                  },
                                });
                              }
                            }}
                            onShareBoard={() => {
                              setWhiteboardPresenter('You');
                              if (activeCallIdRef.current) {
                                signalChRef.current?.send({
                                  type: 'broadcast',
                                  event: 'whiteboard_open',
                                  payload: {
                                    sessionId: activeCallIdRef.current,
                                    open: true,
                                    presenterName:
                                      (user?.user_metadata?.display_name as string) ||
                                      (user?.user_metadata?.full_name as string) ||
                                      'Participant',
                                  },
                                });
                                toast.success('Board shared with call participants');
                              }
                            }}
                            onStroke={(segment) => {
                              setWhiteboardPresenter('You');
                              if (activeCallIdRef.current) {
                                signalChRef.current?.send({
                                  type: 'broadcast',
                                  event: 'whiteboard_stroke',
                                  payload: {
                                    sessionId: activeCallIdRef.current,
                                    segment,
                                    presenterName:
                                      (user?.user_metadata?.display_name as string) ||
                                      (user?.user_metadata?.full_name as string) ||
                                      'Participant',
                                  },
                                });
                              }
                            }}
                            onClear={() => {
                              if (activeCallIdRef.current) {
                                signalChRef.current?.send({
                                  type: 'broadcast',
                                  event: 'whiteboard_clear',
                                  payload: { sessionId: activeCallIdRef.current },
                                });
                              }
                            }}
                          />
                        )}
                      </div>
                    ) : whiteboardOpen ? (
                      <CallWhiteboardOverlay
                        open
                        embedded
                        initialTab={whiteboardTab}
                        onTabChange={setWhiteboardTab}
                        onClose={() => setWhiteboardOpen(false)}
                        remoteStroke={remoteStroke}
                        remoteClearTick={remoteClearTick}
                        codeContent={codeCanvasContent}
                        onCodeChange={(next) => {
                          setCodeCanvasContent(next);
                          setWhiteboardPresenter('You');
                          if (activeCallIdRef.current) {
                            signalChRef.current?.send({
                              type: 'broadcast',
                              event: 'code_canvas_update',
                              payload: {
                                sessionId: activeCallIdRef.current,
                                code: next,
                                presenterName:
                                  (user?.user_metadata?.display_name as string) ||
                                  (user?.user_metadata?.full_name as string) ||
                                  'Participant',
                              },
                            });
                          }
                        }}
                        onShareBoard={() => {
                          setWhiteboardPresenter('You');
                          if (activeCallIdRef.current) {
                            signalChRef.current?.send({
                              type: 'broadcast',
                              event: 'whiteboard_open',
                              payload: {
                                sessionId: activeCallIdRef.current,
                                open: true,
                                presenterName:
                                  (user?.user_metadata?.display_name as string) ||
                                  (user?.user_metadata?.full_name as string) ||
                                  'Participant',
                              },
                            });
                            toast.success('Board shared with call participants');
                          }
                        }}
                        onStroke={(segment) => {
                          setWhiteboardPresenter('You');
                          if (activeCallIdRef.current) {
                            signalChRef.current?.send({
                              type: 'broadcast',
                              event: 'whiteboard_stroke',
                              payload: {
                                sessionId: activeCallIdRef.current,
                                segment,
                                presenterName:
                                  (user?.user_metadata?.display_name as string) ||
                                  (user?.user_metadata?.full_name as string) ||
                                  'Participant',
                              },
                            });
                          }
                        }}
                        onClear={() => {
                          if (activeCallIdRef.current) {
                            signalChRef.current?.send({
                              type: 'broadcast',
                              event: 'whiteboard_clear',
                              payload: { sessionId: activeCallIdRef.current },
                            });
                          }
                        }}
                      />
                    ) : null}
                  </div>

                  {/* Desktop Right-Side Vertical Sidebar Rail */}
                  <div className="hidden md:flex flex-col overflow-y-auto w-56 xl:w-64 gap-3 shrink-0 thin-scroll pr-0.5">
                    {liveParticipants.map((lp) => (
                      <ParticipantTile
                        key={lp.normalizedId}
                        participant={lp}
                        compact
                        isPinned={pinnedUserId === lp.normalizedId}
                        onTogglePin={handleTogglePin}
                        className="aspect-video w-full shrink-0"
                      />
                    ))}
                  </div>

                  {/* Mobile Compact Horizontally-Scrollable Strip (strictly above bottom control bar) */}
                  <div className="flex md:hidden flex-row overflow-x-auto gap-2 py-1 h-24 shrink-0 no-scrollbar">
                    {liveParticipants.map((lp) => (
                      <ParticipantTile
                        key={lp.normalizedId}
                        participant={lp}
                        compact
                        isPinned={pinnedUserId === lp.normalizedId}
                        onTogglePin={handleTogglePin}
                        className="h-full w-32 shrink-0"
                      />
                    ))}
                  </div>
                </div>
              </div>
            ) : isMultiParticipantGrid ? (
              <div className="pointer-events-auto relative z-10 w-full h-full pt-16 pb-36 sm:pb-24 px-3.5 sm:px-6 flex flex-col items-center justify-center bg-[#07080d]/95">
                {pinnedParticipant ? (
                  <div className="w-full h-full max-w-6xl flex flex-col md:flex-row gap-3 min-h-0">
                    <ParticipantTile
                      participant={pinnedParticipant}
                      isPinned
                      onTogglePin={handleTogglePin}
                      className="flex-1 min-h-0 w-full h-full"
                    />
                    {unpinnedParticipants.length > 0 && (
                      <div className="flex flex-row md:flex-col overflow-x-auto md:overflow-y-auto gap-2.5 h-24 md:h-full md:w-56 xl:w-64 shrink-0 no-scrollbar">
                        {unpinnedParticipants.map((lp) => (
                          <ParticipantTile
                            key={lp.normalizedId}
                            participant={lp}
                            compact
                            isPinned={false}
                            onTogglePin={handleTogglePin}
                            className="h-full w-32 md:w-full md:h-auto md:aspect-video shrink-0"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    className={`w-full grid ${gridColsClass} ${
                      liveParticipants.length === 3 ? 'gap-3.5 sm:gap-4' : 'gap-3'
                    } max-h-full overflow-y-auto thin-scroll py-1`}
                  >
                    {liveParticipants.map((lp) => (
                      <ParticipantTile
                        key={lp.normalizedId}
                        participant={lp}
                        isPinned={false}
                        onTogglePin={handleTogglePin}
                        className={
                          liveParticipants.length === 3
                            ? 'min-h-[150px] sm:min-h-0 aspect-[16/10] sm:aspect-video w-full'
                            : 'aspect-video w-full'
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : showActiveVideo ? (
              <>
                <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/75 to-transparent" />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/85 to-transparent" />

                {captionsOn && liveCaption && (
                  <div className="pointer-events-none absolute bottom-40 md:bottom-28 left-1/2 -translate-x-1/2 z-20 max-w-[85vw] sm:max-w-lg px-4 py-2 rounded-xl bg-black/70 backdrop-blur-md text-xs text-white text-center border border-white/10">
                    {liveCaption}
                  </div>
                )}
              </>
            ) : (
              <div className="relative z-10 flex flex-col items-center text-center space-y-5 px-6">
                <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-white/10 border border-white/15 backdrop-blur-md text-[11px] font-medium text-purple-200 tracking-wide uppercase">
                  {call.status === 'on_hold' ? (
                    <Pause className="h-3.5 w-3.5 text-amber-300" />
                  ) : call.callType === 'video' ? (
                    <Video className="h-3.5 w-3.5" />
                  ) : (
                    <Phone className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {call.status === 'on_hold'
                      ? 'Call on Hold'
                      : call.direction === 'incoming' && call.status === 'ringing'
                        ? `Incoming ${call.callType === 'video' ? 'Video' : 'Voice'} Call`
                        : call.status === 'ringing'
                          ? `Calling (${call.callType === 'video' ? 'Video' : 'Voice'})`
                          : `${call.callType === 'video' ? 'Video' : 'Voice'} Call Active`}
                  </span>
                </div>

                <div className="relative flex items-center justify-center my-2">
                  <span className="absolute h-44 w-44 rounded-full bg-purple-500/15 animate-ping" />
                  <span className="absolute h-36 w-36 rounded-full bg-emerald-500/15 animate-pulse" />
                  <span className="absolute h-28 w-28 rounded-full border border-white/20" />
                  <div className="relative h-24 w-24 rounded-full ring-2 ring-white/30 shadow-2xl overflow-hidden flex items-center justify-center bg-gradient-to-br from-purple-600 to-slate-800">
                    {call.peer.avatar ? (
                      <img src={call.peer.avatar} alt={call.peer.name} className="h-full w-full object-cover" />
                    ) : (
                      <span className="font-heading text-3xl font-bold text-white">
                        {(call.peer.name || 'A')[0].toUpperCase()}
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <h2 className="font-heading text-2xl sm:text-3xl font-bold text-white tracking-tight">
                    {call.peer.name}
                  </h2>
                  {(call.peer.username || call.peer.averiaId) && (
                    <p className="text-xs font-mono text-purple-300 mt-1">
                      {call.peer.username ? `@${call.peer.username}` : ''}
                      {call.peer.username && call.peer.averiaId ? ' · ' : ''}
                      {call.peer.averiaId || ''}
                    </p>
                  )}
                  <p className="text-sm text-white/75 mt-2 font-medium">
                    {call.status === 'on_hold'
                      ? 'Paused due to cellular call'
                      : call.direction === 'incoming' && call.status === 'ringing'
                        ? 'Ringing…'
                        : call.status === 'ringing'
                          ? 'Calling…'
                          : formatDuration(duration)}
                  </p>
                  {call.status === 'on_hold' && (
                    <Button
                      size="sm"
                      onClick={resumeFromHold}
                      className="mt-4 gap-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black font-semibold pointer-events-auto"
                    >
                      <Play className="h-3.5 w-3.5" /> Resume Call
                    </Button>
                  )}
                </div>
              </div>
            )}

            <div className="pointer-events-auto absolute top-3 inset-x-0 z-20 flex flex-col gap-1.5 px-3 w-full">
              <div className="flex items-center justify-between gap-2 w-full">
                <div className="min-w-0 flex-1 flex items-center gap-1.5 overflow-hidden">
                  {call.status === 'active' && (
                    <>
                      <div className="min-w-0 px-2.5 py-1.5 rounded-full bg-black/55 backdrop-blur-xl text-xs font-medium text-white flex items-center gap-1.5 border border-white/15 shadow-lg">
                        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                        <span className="max-w-[110px] sm:max-w-[160px] truncate">
                          {call.groupName || call.peer.name}
                        </span>
                        <span className="font-mono text-emerald-400 shrink-0">{formatDuration(duration)}</span>
                      </div>
                      {(recording || peerRecording) && (
                        <div className="shrink-0 px-2 py-1 rounded-full bg-red-600/85 text-white text-[10px] font-bold flex items-center gap-1 animate-pulse">
                          <Circle className="h-2 w-2 fill-white" /> REC
                        </div>
                      )}
                      {showStageOrGridBackdrop && (
                        <button
                          type="button"
                          onClick={() => void toggleDataSaver()}
                          title="Toggle Data Saver Audio"
                          className={`shrink-0 px-2 py-1 rounded-full backdrop-blur-md text-[10px] font-mono border flex items-center gap-1 transition ${
                            dataSaver ? 'bg-amber-500/20 border-amber-400/50 text-amber-200' : 'bg-black/50 border-white/15 text-white/85'
                          }`}
                        >
                          <Signal className={`h-3 w-3 shrink-0 ${callStats.quality === 3 ? 'text-emerald-400' : callStats.quality === 2 ? 'text-amber-400' : 'text-red-400'}`} />
                          <span>{callStats.rttMs !== null ? `${callStats.rttMs}ms` : 'HD'}</span>
                          <span className="hidden sm:inline">
                            {callStats.resolution && !dataSaver ? ` · ${callStats.resolution}` : ''}
                            {dataSaver ? ' · Audio Saver' : ''}
                          </span>
                        </button>
                      )}
                    </>
                  )}
                </div>

                <div className="shrink-0 flex items-center gap-1.5">
                  {call.status !== 'ringing' && (
                    <>
                      {showActiveVideo && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="md:hidden shrink-0 h-8 px-2 rounded-full text-[11px] font-medium text-white/90 bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/10"
                          onClick={() => setVideoFitMode((m) => (m === 'contain' || (m === 'auto' && isRemoteScreenSharing) ? 'cover' : 'contain'))}
                          title="Toggle Fit / Fill"
                        >
                          {useContainFit ? 'Fill' : 'Fit'}
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        className="hidden sm:inline-flex h-9 w-9 shrink-0 rounded-full text-white/90 bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/10"
                        onClick={() => void toggleFullscreen()}
                        title={isFullscreen ? 'Exit Fullscreen' : 'Maximize Fullscreen'}
                        aria-label={isFullscreen ? 'Exit Fullscreen' : 'Maximize Fullscreen'}
                      >
                        {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="shrink-0 h-8 px-2.5 sm:h-9 sm:px-3 rounded-full text-white/90 bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/10"
                        onClick={() => setMinimized(true)}
                      >
                        <Minimize2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 mr-1" /> PiP
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {/* Subtle non-grid chip for pending/ringing invited users */}
              {call.status === 'active' && ringingInvites.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="px-2.5 py-0.5 rounded-full bg-black/55 border border-white/10 backdrop-blur-md text-[11px] text-amber-300 flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-ping" />
                    <span>
                      Ringing {ringingInvites.map((r) => r.name.split(' ')[0]).slice(0, 3).join(', ')}
                      {ringingInvites.length > 3 ? ` +${ringingInvites.length - 3}` : ''}…
                    </span>
                  </div>
                </div>
              )}
            </div>

            {call.direction === 'incoming' && call.status === 'ringing' ? (
              <div className="pointer-events-auto absolute bottom-14 sm:bottom-16 z-20 flex items-center gap-14">
                <div className="flex flex-col items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void endCall('declined')}
                    aria-label="Decline call"
                    style={{ backgroundColor: '#ef4444', color: '#ffffff' }}
                    className="h-[72px] w-[72px] rounded-full shadow-xl shadow-red-500/40 flex items-center justify-center transition hover:brightness-110 active:scale-95"
                  >
                    <PhoneOff className="h-8 w-8 text-white" />
                  </button>
                  <span className="text-xs text-white/90 font-semibold tracking-wide">Decline</span>
                </div>

                <div className="flex flex-col items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void acceptCall()}
                    aria-label="Accept call"
                    style={{ backgroundColor: '#10b981', color: '#ffffff' }}
                    className="h-[72px] w-[72px] rounded-full shadow-xl shadow-emerald-500/45 animate-pulse flex items-center justify-center transition hover:brightness-110 active:scale-95"
                  >
                    <Phone className="h-8 w-8 text-white" />
                  </button>
                  <span className="text-xs text-emerald-300 font-semibold tracking-wide">Accept</span>
                </div>
              </div>
            ) : (
              <div className="pointer-events-auto absolute bottom-6 sm:bottom-10 inset-x-0 z-20 px-3 flex justify-center">
                <div className="grid grid-cols-5 gap-2.5 max-w-[340px] w-full mx-auto place-items-center md:flex md:flex-row md:max-w-none md:w-auto md:gap-3 px-3.5 py-3 md:px-5 md:py-3 rounded-3xl md:rounded-full bg-black/55 border border-white/15 backdrop-blur-2xl shadow-2xl">
                  <button
                    type="button"
                    onClick={() => void toggleMute()}
                    title={muted ? 'Unmute Mic' : 'Mute Mic'}
                    className={`h-11 w-11 rounded-full flex items-center justify-center transition ${muted ? 'bg-white text-black' : 'bg-white/15 hover:bg-white/25 text-white'}`}
                  >
                    {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                  </button>
                  <button
                    type="button"
                    onClick={toggleSpeaker}
                    title={speakerMuted ? 'Unmute Speaker' : 'Mute Speaker'}
                    className={`h-11 w-11 rounded-full flex items-center justify-center transition ${speakerMuted ? 'bg-white text-black' : 'bg-white/15 hover:bg-white/25 text-white'}`}
                  >
                    {speakerMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
                  </button>
                  {call.callType === 'video' && (
                    <button
                      type="button"
                      onClick={() => void toggleCam()}
                      title={camOff ? 'Turn Camera On' : 'Turn Camera Off'}
                      className={`h-11 w-11 rounded-full flex items-center justify-center transition ${camOff ? 'bg-white text-black' : 'bg-white/15 hover:bg-white/25 text-white'}`}
                    >
                      {camOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
                    </button>
                  )}
                  {call.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => void toggleScreenShare()}
                      title="Screen Share"
                      className={`h-11 w-11 rounded-full flex items-center justify-center transition ${sharing ? 'bg-primary text-black' : 'bg-white/15 hover:bg-white/25 text-white'}`}
                    >
                      <MonitorUp className="h-5 w-5" />
                    </button>
                  )}
                  {call.status === 'active' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setWhiteboardOpen((v) => {
                            const next = !v;
                            if (next) setWhiteboardPresenter('You');
                            return next;
                          });
                        }}
                        title="Live Sketch Whiteboard"
                        className={`h-10 w-10 rounded-full flex items-center justify-center transition ${whiteboardOpen ? 'bg-cyan-400 text-black' : 'bg-white/15 hover:bg-white/25 text-white'}`}
                      >
                        <PenTool className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={toggleRecording}
                        title={recording ? 'Stop Recording' : 'Record Call'}
                        className={`h-10 w-10 rounded-full flex items-center justify-center transition ${recording ? 'bg-red-600 text-white animate-pulse' : 'bg-white/15 hover:bg-white/25 text-white'}`}
                      >
                        <Circle className={`h-4 w-4 ${recording ? 'fill-white' : 'text-red-400'}`} />
                      </button>
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setReactionsOpen((v) => !v)}
                          title="Send Live Reaction"
                          className="h-10 w-10 rounded-full flex items-center justify-center bg-white/15 hover:bg-white/25 text-white transition"
                        >
                          <Smile className="h-4 w-4" />
                        </button>
                        {reactionsOpen && (
                          <div className="absolute bottom-14 left-1/2 -translate-x-1/2 flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-black/85 border border-white/15 backdrop-blur-xl shadow-2xl">
                            {['👍', '❤️', '😂', '🔥'].map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => sendReaction(emoji)}
                                className="text-xl hover:scale-125 transition px-1"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setCaptionsOn((v) => !v)}
                        title={captionsOn ? 'Disable Live Captions' : 'Enable Live Captions'}
                        className={`h-10 w-10 rounded-full flex items-center justify-center transition ${captionsOn ? 'bg-primary text-black' : 'bg-white/15 hover:bg-white/25 text-white'}`}
                      >
                        <Subtitles className="h-4 w-4" />
                      </button>
                    </>
                  )}
                  {call.status !== 'ringing' && (
                    <button
                      type="button"
                      onClick={() => setAddParticipantOpen(true)}
                      title="Add Participant"
                      aria-label="Add Participant"
                      className="h-11 w-11 rounded-full flex items-center justify-center bg-white/15 hover:bg-white/25 text-white transition"
                    >
                      <UserPlus className="h-5 w-5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void endCall('ended')}
                    aria-label="End call"
                    style={{ backgroundColor: '#ef4444', color: '#ffffff' }}
                    className="h-11 w-11 md:h-12 md:w-12 rounded-full shadow-lg shadow-red-500/40 flex items-center justify-center transition hover:brightness-110 active:scale-95"
                  >
                    <PhoneOff className="h-5 w-5 text-white" />
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </CallContext.Provider>
  );
}

import {
  createContext, useContext, useState, useRef, useEffect, useCallback, ReactNode,
} from 'react';
import {
  Phone, PhoneOff, Video, VideoOff, Mic, MicOff, MonitorUp, Minimize2, Maximize2,
  Volume2, VolumeX, Pause, Play, UserPlus, PenTool, Circle, Smile, Subtitles, Signal,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { UserAvatar } from '@/components/UserAvatar';
import { AddParticipantModal } from '@/components/chat/AddParticipantModal';
import { CallWhiteboardOverlay, type StrokeSegment } from '@/components/call/CallWhiteboardOverlay';
import type { ChatProfile } from '@/components/chat/NewChatModal';
import { saveCallRecording } from '@/lib/callRecordingsDb';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { isTableUnavailableForSession, markTableUnavailableIf404 } from '@/lib/supabaseTableGuard';
import { emitSmartChromeOverlay, logUserActivity, pushUserNotification } from '@/lib/activityLedger';
import { registerNativePushToken } from '@/lib/nativePush';
import { toast } from 'sonner';

const sb = supabase as any;

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
    // Public TURN relay servers for reliable 4G mobile <-> Wi-Fi laptop NAT traversal
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turns:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  iceCandidatePoolSize: 6,
};

function getMediaConstraints(callType: 'audio' | 'video'): MediaStreamConstraints {
  return {
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
    video:
      callType === 'video'
        ? {
            facingMode: 'user',
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
          }
        : false,
  };
}

async function applyVideoBitrateCap(pc: RTCPeerConnection, maxBitrate = 1_500_000) {
  try {
    const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
    if (!sender || typeof sender.getParameters !== 'function') return;
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    params.encodings[0].maxBitrate = maxBitrate;
    await sender.setParameters(params);
  } catch {
    // Browser may restrict setParameters until negotiation finishes
  }
}

export interface CallPeer {
  userId: string;
  name: string;
  username?: string | null;
  avatar?: string | null;
  averiaId?: string | null;
}

interface ActiveCallState {
  sessionId: string;
  threadId: string;
  peer: CallPeer;
  callType: 'audio' | 'video';
  direction: 'outgoing' | 'incoming';
  status: 'ringing' | 'active' | 'on_hold';
}

interface ConferencePeer {
  userId: string;
  name: string;
  avatar: string | null;
  muted: boolean;
  speaking: boolean;
  stream: MediaStream | null;
}

interface CallContextValue {
  activeCall: ActiveCallState | null;
  isCallMinimized: boolean;
  isDirectCallPending: boolean;
  startCall: (peer: CallPeer, callType: 'audio' | 'video', threadId: string) => Promise<void>;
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

/**
 * Singleton tone controller (guarantees ONLY ONE ringtone/tone instance plays at a time):
 * - Outgoing Caller: soft `/sounds/ringback.mp3` or Web Audio 425 Hz telecom ringback
 * - Incoming Callee: loud `/sounds/ringtone.mp3` (vol 1.0) or crisp harmonic bell melody + vibrate
 * - Busy tone: short rapid 480/620 Hz beeps
 * - Unavailable tone: subtle descending 3-tone chime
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
    } catch {
      // Autoplay blocked or Web Audio unavailable
    }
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
  const [remoteStreamVersion, setRemoteStreamVersion] = useState(0);
  const [hasRemoteVideoFrame, setHasRemoteVideoFrame] = useState(false);
  const [isDirectCallPending, setIsDirectCallPending] = useState<boolean>(() =>
    typeof window !== 'undefined' ? Boolean((window as any).__AVERIA_DIRECT_CALL__) : false
  );
  const [addParticipantOpen, setAddParticipantOpen] = useState(false);
  const [conferencePeers, setConferencePeers] = useState<ConferencePeer[]>([]);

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

  // ---- All refs declared strictly before callbacks & effects ----
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const recordingStartedAtRef = useRef<number>(0);
  const recognitionRef = useRef<any>(null);
  const transcriptLinesRef = useRef<string[]>([]);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const isScreenSharingRef = useRef<boolean>(false);
  const mutedRef = useRef<boolean>(false);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const callRef = useRef<ActiveCallState | null>(null);
  const activeCallIdRef = useRef<string | null>(null);
  const incomingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const seenIceRef = useRef<number>(0);
  const toneRef = useRef(createTonePlayer());
  const missTimerRef = useRef<number | null>(null);
  const disconnectRestartTimerRef = useRef<number | null>(null);
  const heartbeatSendTimerRef = useRef<number | null>(null);
  const heartbeatCheckTimerRef = useRef<number | null>(null);
  const lastPeerHeartbeatRef = useRef<number>(Date.now());
  const iceRestartedRef = useRef<boolean>(false);
  const signalChRef = useRef<any>(null);
  const desktopNotifRef = useRef<Notification | null>(null);
  const accessTokenRef = useRef<string>('');
  const pendingNativeConsumedRef = useRef<boolean>(false);

  useEffect(() => {
    accessTokenRef.current = session?.access_token || '';
  }, [session?.access_token]);

  // ---- Leaf callbacks (zero forward references) ----
  const stopScreenShareStreams = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      screenStreamRef.current = null;
    }
    const wasSharing = isScreenSharingRef.current;
    isScreenSharingRef.current = false;
    setSharing(false);
    try { (window as any)?.AveriaNativeCall?.stopScreenShare?.(); } catch {}
    if (wasSharing && activeCallIdRef.current) {
      signalChRef.current?.send({
        type: 'broadcast',
        event: 'screen_share_state',
        payload: { sessionId: activeCallIdRef.current, sharing: false },
      });
    }
  }, []);

  const dismissNativeAndDesktopNotifications = useCallback(() => {
    try {
      toneRef.current.stop();
    } catch {}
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
  }, []);

  const syncRemoteVideoLive = useCallback((remote: MediaStream | null) => {
    const vid = remoteVideoRef.current;
    if (!vid) return;
    if (remote && remote.getVideoTracks().some((t) => t.readyState === 'live')) {
      vid.play?.().catch(() => {});
      if (vid.videoWidth > 0) {
        setHasRemoteVideoFrame(true);
      }
    }
  }, []);

  const stopTonesAndTimers = useCallback(() => {
    toneRef.current.stop();
    if (missTimerRef.current !== null) {
      window.clearTimeout(missTimerRef.current);
      missTimerRef.current = null;
    }
    if (heartbeatSendTimerRef.current !== null) {
      window.clearInterval(heartbeatSendTimerRef.current);
      heartbeatSendTimerRef.current = null;
    }
    if (heartbeatCheckTimerRef.current !== null) {
      window.clearInterval(heartbeatCheckTimerRef.current);
      heartbeatCheckTimerRef.current = null;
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

  const attachStreamsToElements = useCallback(() => {
    if (localVideoRef.current) {
      localVideoRef.current.muted = true;
      if (localStreamRef.current && localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      localVideoRef.current.play?.().catch(() => {});
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
      }
      remoteVideoRef.current.muted = false;
      remoteVideoRef.current.play?.().catch(() => {});
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      const audioTracks = remoteStreamRef.current.getAudioTracks();
      if (audioTracks.length > 0) {
        const audioStream = new MediaStream(audioTracks);
        remoteAudioRef.current.srcObject = audioStream;
      }
      remoteAudioRef.current.muted = speakerMuted;
      remoteAudioRef.current.play?.().catch(() => {});
    }
  }, [speakerMuted]);

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription || pendingIceRef.current.length === 0) return;
    const queued = [...pendingIceRef.current];
    pendingIceRef.current = [];
    for (const candidate of queued) {
      try { await pc.addIceCandidate(new RTCIceCandidate(candidate)); } catch {}
    }
  }, []);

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

  const cleanupMedia = useCallback((preserveTone = false) => {
    if (!preserveTone) {
      stopTonesAndTimers();
    } else {
      if (missTimerRef.current !== null) {
        window.clearTimeout(missTimerRef.current);
        missTimerRef.current = null;
      }
      if (heartbeatSendTimerRef.current !== null) {
        window.clearInterval(heartbeatSendTimerRef.current);
        heartbeatSendTimerRef.current = null;
      }
      if (heartbeatCheckTimerRef.current !== null) {
        window.clearInterval(heartbeatCheckTimerRef.current);
        heartbeatCheckTimerRef.current = null;
      }
    }
    try { (window as any)?.AveriaNativeCall?.abandonCallAudioFocus?.(); } catch {}
    try { pcRef.current?.close(); } catch {}
    pcRef.current = null;
    peersRef.current.forEach((p) => { try { p.close(); } catch {} });
    peersRef.current.clear();
    remoteStreamsRef.current.forEach((s) => { s.getTracks().forEach((t) => t.stop()); });
    remoteStreamsRef.current.clear();
    setConferencePeers([]);
    setAddParticipantOpen(false);
    setWhiteboardOpen(false);
    setReactionsOpen(false);
    setPeerRecording(false);
    setDataSaver(false);
    setCaptionsOn(false);
    setLiveCaption('');
    setCallStats({ rttMs: null, resolution: null, quality: 3 });

    // Stop active MediaRecorder if running
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try { recorderRef.current.stop(); } catch {}
    }
    recorderRef.current = null;
    setRecording(false);

    // Stop live SpeechRecognition if running
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch {}
      recognitionRef.current = null;
    }

    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    remoteStreamRef.current?.getTracks().forEach((t) => t.stop());
    remoteStreamRef.current = null;
    stopScreenShareStreams();

    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;

    incomingOfferRef.current = null;
    pendingIceRef.current = [];
    seenIceRef.current = 0;
    iceRestartedRef.current = false;
    activeCallIdRef.current = null;
    setMuted(false);
    mutedRef.current = false;
    setSpeakerMuted(false);
    setCamOff(false);
    setIsRemoteScreenSharing(false);
    setVideoFitMode('auto');
    setMinimized(false);
    setRemoteStreamVersion(0);
    setHasRemoteVideoFrame(false);
    setIsDirectCallPending(false);
    try { (window as any).__AVERIA_DIRECT_CALL__ = null; } catch {}
    if (disconnectRestartTimerRef.current !== null) {
      window.clearTimeout(disconnectRestartTimerRef.current);
      disconnectRestartTimerRef.current = null;
    }
    dismissNativeAndDesktopNotifications();
  }, [stopTonesAndTimers, stopScreenShareStreams, dismissNativeAndDesktopNotifications]);

  const endCall = useCallback(async (reason: 'ended' | 'declined' | 'missed' | 'busy' = 'ended') => {
    const active = callRef.current;
    const sid = active?.sessionId || activeCallIdRef.current;
    const playToneAfter = reason === 'busy' || reason === 'missed';

    // Save optional live captions transcript note card into chat thread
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

    stopScreenShareStreams();
    dismissNativeAndDesktopNotifications();
    cleanupMedia(playToneAfter);
    setCall(null);
    void clearCallNotifications();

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
  }, [cleanupMedia, clearCallNotifications, dismissNativeAndDesktopNotifications, stopScreenShareStreams, user]);

  const handleIncomingCallPayload = useCallback(async (row: any) => {
    if (!user || !row?.id || row.callee_id !== user.id || row.status !== 'ringing') return;
    // Deduplicate same session
    if (activeCallIdRef.current === row.id) return;
    // Busy on another call -> notify caller with status = 'busy'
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
    incomingOfferRef.current = row.offer ?? null;
    const peer = await resolveCallerProfile(row.caller_id);

    setCall({
      sessionId: row.id,
      threadId: row.thread_id,
      peer,
      callType: row.call_type === 'video' ? 'video' : 'audio',
      direction: 'incoming',
      status: 'ringing',
    });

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
        const n = new Notification(peer.name, {
          body: `Incoming ${row.call_type === 'video' ? 'Video' : 'Voice'} Call…`,
          tag: 'averia-call',
          requireInteraction: true,
          icon: peer.avatar || '/averia-logo.png',
        });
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
  }, [resolveCallerProfile, user]);

  const createPeerConnection = useCallback((sessionId: string) => {
    const pc = new RTCPeerConnection(ICE_SERVERS);
    const remote = new MediaStream();
    remoteStreamRef.current = remote;

    pc.ontrack = (event) => {
      const bindTrackHandlers = (track: MediaStreamTrack) => {
        track.onunmute = () => {
          attachStreamsToElements();
          remoteAudioRef.current?.play?.().catch(() => {});
          remoteVideoRef.current?.play?.().catch(() => {});
          if (track.kind === 'video') {
            syncRemoteVideoLive(remote);
          }
        };
      };

      if (event.streams && event.streams[0]) {
        event.streams[0].getTracks().forEach((track) => {
          if (!remote.getTracks().some((t) => t.id === track.id)) {
            remote.addTrack(track);
            bindTrackHandlers(track);
          }
        });
      } else if (event.track && !remote.getTracks().some((t) => t.id === event.track.id)) {
        remote.addTrack(event.track);
        bindTrackHandlers(event.track);
      }
      setRemoteStreamVersion((v) => v + 1);
      attachStreamsToElements();
      syncRemoteVideoLive(remote);
      remoteAudioRef.current?.play?.().catch(() => {});
      remoteVideoRef.current?.play?.().catch(() => {});
    };

    pc.onicecandidate = async (event) => {
      if (!event.candidate || isTableUnavailableForSession('call_sessions')) return;
      try {
        const { data: row } = await sb
          .from('call_sessions')
          .select('ice_candidates')
          .eq('id', sessionId)
          .maybeSingle();
        const prev = Array.isArray(row?.ice_candidates) ? row.ice_candidates : [];
        await sb
          .from('call_sessions')
          .update({ ice_candidates: [...prev, { from: user?.id, candidate: event.candidate.toJSON() }] })
          .eq('id', sessionId);
      } catch {}
    };

    const attemptSoftIceRestart = () => {
      if (!iceRestartedRef.current) {
        iceRestartedRef.current = true;
        try { pc.restartIce?.(); } catch {}
      }
    };

    // Never auto-end voice/video calls on transient ICE states; only end via hangup or heartbeat loss
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        if (disconnectRestartTimerRef.current !== null) {
          window.clearTimeout(disconnectRestartTimerRef.current);
          disconnectRestartTimerRef.current = null;
        }
        stopTonesAndTimers();
        dismissNativeAndDesktopNotifications();
        iceRestartedRef.current = false;
        localStreamRef.current?.getAudioTracks().forEach((t) => {
          if (!mutedRef.current) t.enabled = true;
        });
        setCall((prev) => (prev ? { ...prev, status: 'active' } : prev));
      } else if (pc.connectionState === 'failed') {
        attemptSoftIceRestart();
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        if (disconnectRestartTimerRef.current !== null) {
          window.clearTimeout(disconnectRestartTimerRef.current);
          disconnectRestartTimerRef.current = null;
        }
        iceRestartedRef.current = false;
        stopTonesAndTimers();
        dismissNativeAndDesktopNotifications();
      } else if (pc.iceConnectionState === 'failed') {
        attemptSoftIceRestart();
      } else if (pc.iceConnectionState === 'disconnected') {
        if (disconnectRestartTimerRef.current !== null) {
          window.clearTimeout(disconnectRestartTimerRef.current);
        }
        disconnectRestartTimerRef.current = window.setTimeout(() => {
          if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
            attemptSoftIceRestart();
          }
        }, 4000);
      }
    };

    pcRef.current = pc;
    return pc;
  }, [attachStreamsToElements, dismissNativeAndDesktopNotifications, stopTonesAndTimers, syncRemoteVideoLive, user?.id]);

  const startCall = useCallback(async (peer: CallPeer, callType: 'audio' | 'video', threadId: string) => {
    if (!user) return;
    if (isTableUnavailableForSession('call_sessions')) {
      toast.error('Calling backend requires applying the latest Supabase migration.');
      return;
    }
    cleanupMedia();

    try {
      const stream = await navigator.mediaDevices.getUserMedia(getMediaConstraints(callType));
      localStreamRef.current = stream;

      const tempId = crypto.randomUUID();
      activeCallIdRef.current = tempId;
      const pc = createPeerConnection(tempId);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      await applyVideoBitrateCap(pc, 1_500_000);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      try { (window as any)?.AveriaNativeCall?.requestCallAudioFocus?.(); } catch {}

      const payloadRow = {
        id: tempId,
        thread_id: threadId,
        caller_id: user.id,
        callee_id: peer.userId,
        call_type: callType,
        status: 'ringing',
        offer: { type: offer.type, sdp: offer.sdp },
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
        payload: sessionRow ?? payloadRow,
      });

      setCall({
        sessionId: sessionRow.id,
        threadId,
        peer,
        callType,
        direction: 'outgoing',
        status: 'ringing',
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
      toast.error(err?.message || 'Microphone/camera access denied');
    }
  }, [cleanupMedia, createPeerConnection, user]);

  const acceptCall = useCallback(async () => {
    const active = callRef.current;
    if (!active || !user) return;
    stopTonesAndTimers();
    dismissNativeAndDesktopNotifications();
    void clearCallNotifications();

    try {
      let offer = incomingOfferRef.current;
      if (!offer) {
        const { data: latestRow } = await sb
          .from('call_sessions')
          .select('offer, ice_candidates')
          .eq('id', active.sessionId)
          .maybeSingle();
        offer = latestRow?.offer ?? null;
        if (Array.isArray(latestRow?.ice_candidates)) {
          for (const entry of latestRow.ice_candidates) {
            if (entry?.from !== user.id && entry?.candidate) {
              pendingIceRef.current.push(entry.candidate);
            }
          }
          seenIceRef.current = latestRow.ice_candidates.length;
        }
      }

      if (!offer) {
        toast.error('Waiting for caller signal — please try again.');
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia(getMediaConstraints(active.callType));
      localStreamRef.current = stream;

      const pc = createPeerConnection(active.sessionId);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      await applyVideoBitrateCap(pc, 1_500_000);

      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      await flushPendingIce(pc);
      syncRemoteVideoLive(remoteStreamRef.current);

      if (pc.signalingState !== 'have-remote-offer') {
        throw new Error(`Unexpected signaling state: ${pc.signalingState}`);
      }

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      syncRemoteVideoLive(remoteStreamRef.current);

      try { (window as any)?.AveriaNativeCall?.requestCallAudioFocus?.(); } catch {}

      await sb
        .from('call_sessions')
        .update({
          status: 'active',
          answer: { type: answer.type, sdp: answer.sdp },
        })
        .eq('id', active.sessionId);

      lastPeerHeartbeatRef.current = Date.now();
      setCall((prev) => (prev ? { ...prev, status: 'active' } : prev));
      remoteAudioRef.current?.play?.().catch(() => {});
      remoteVideoRef.current?.play?.().catch(() => {});
    } catch (err: any) {
      toast.error(err?.message || 'Could not establish call');
      await endCall('declined');
    }
  }, [clearCallNotifications, createPeerConnection, dismissNativeAndDesktopNotifications, endCall, flushPendingIce, stopTonesAndTimers, syncRemoteVideoLive, user]);

  const inviteParticipant = useCallback(async (profile: ChatProfile) => {
    const active = callRef.current;
    if (!active || !user || !profile.user_id) return;
    const peerName = profile.display_name || profile.full_name || 'Averia User';

    // Track in conference state immediately
    setConferencePeers((prev) =>
      prev.some((p) => p.userId === profile.user_id)
        ? prev
        : [...prev, { userId: profile.user_id, name: peerName, avatar: profile.avatar_url ?? null, muted: false, speaking: false, stream: null }]
    );

    // Record in call_participants if migration is applied
    if (!isTableUnavailableForSession('call_participants')) {
      const { error } = await sb.from('call_participants').upsert({
        session_id: active.sessionId,
        user_id: profile.user_id,
        status: 'ringing',
      });
      if (error) markTableUnavailableIf404('call_participants', error);
    }

    // Ring the invited user via instant broadcast
    signalChRef.current?.send({
      type: 'broadcast',
      event: 'incoming_call',
      payload: {
        id: crypto.randomUUID(),
        session_id: active.sessionId,
        thread_id: active.threadId,
        caller_id: user.id,
        callee_id: profile.user_id,
        call_type: active.callType,
        status: 'ringing',
        offer: incomingOfferRef.current,
        is_group: true,
      },
    });

    void pushUserNotification({
      userId: profile.user_id,
      type: 'call',
      title: `Conference ${active.callType} call`,
      body: `You were invited to join ${active.peer.name}`,
      actionUrl: '/chat',
    });

    toast.success(`Invited ${peerName} to the call`);
  }, [user]);

  const startGroupCall = useCallback(async (peers: CallPeer[], callType: 'audio' | 'video', threadId: string, groupName: string) => {
    if (!user || peers.length === 0) return;
    const primary = peers[0];
    await startCall(
      { userId: primary.userId, name: groupName, avatar: primary.avatar, averiaId: `${peers.length + 1} members` },
      callType,
      threadId
    );

    // Ring all remaining group members simultaneously
    const others = peers.slice(1);
    setConferencePeers(
      peers.map((p) => ({
        userId: p.userId,
        name: p.name,
        avatar: p.avatar ?? null,
        muted: false,
        speaking: false,
        stream: null,
      }))
    );

    for (const p of others) {
      signalChRef.current?.send({
        type: 'broadcast',
        event: 'incoming_call',
        payload: {
          id: crypto.randomUUID(),
          thread_id: threadId,
          caller_id: user.id,
          callee_id: p.userId,
          call_type: callType,
          status: 'ringing',
          is_group: true,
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
    localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !muted; });
    localStreamRef.current?.getVideoTracks().forEach((t) => { t.enabled = !camOff; });
    try { (window as any)?.AveriaNativeCall?.requestCallAudioFocus?.(); } catch {}
    lastPeerHeartbeatRef.current = Date.now();
    setCall((prev) => (prev ? { ...prev, status: 'active' } : prev));
  }, [muted, camOff]);

  // ---- Effects (all callbacks already declared above -> ZERO TDZ risk) ----
  useEffect(() => {
    isScreenSharingRef.current = sharing;
    if (!sharing) {
      lastPeerHeartbeatRef.current = Date.now();
    }
  }, [sharing]);

  useEffect(() => {
    callRef.current = call;
    activeCallIdRef.current = call?.sessionId ?? null;
    if (!call) {
      stopScreenShareStreams();
      dismissNativeAndDesktopNotifications();
    } else if (call.status === 'active') {
      dismissNativeAndDesktopNotifications();
    }
  }, [call, dismissNativeAndDesktopNotifications, stopScreenShareStreams]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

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

  // Call duration timer + 4s heartbeat ping (auto-end if peer misses heartbeats >12s)
  useEffect(() => {
    if (!call || call.status !== 'active') {
      if (!call) setDuration(0);
      return;
    }
    stopTonesAndTimers();
    lastPeerHeartbeatRef.current = Date.now();

    const durationId = window.setInterval(() => setDuration((d) => d + 1), 1000);

    heartbeatSendTimerRef.current = window.setInterval(() => {
      if (activeCallIdRef.current) {
        signalChRef.current?.send({
          type: 'broadcast',
          event: 'heartbeat',
          payload: { sessionId: activeCallIdRef.current, from: user?.id, ts: Date.now() },
        });
      }
    }, 4000);

    heartbeatCheckTimerRef.current = window.setInterval(() => {
      if (document.hidden || isScreenSharingRef.current) {
        lastPeerHeartbeatRef.current = Date.now();
        return;
      }
      if (callRef.current?.status === 'active' && Date.now() - lastPeerHeartbeatRef.current > 35000) {
        toast.info('Call Ended');
        void endCall('ended');
      }
    }, 4000);

    const onVisibility = () => {
      if (!document.hidden) {
        lastPeerHeartbeatRef.current = Date.now();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(durationId);
      if (heartbeatSendTimerRef.current !== null) {
        window.clearInterval(heartbeatSendTimerRef.current);
        heartbeatSendTimerRef.current = null;
      }
      if (heartbeatCheckTimerRef.current !== null) {
        window.clearInterval(heartbeatCheckTimerRef.current);
        heartbeatCheckTimerRef.current = null;
      }
    };
  }, [call?.sessionId, call?.status, user?.id, stopTonesAndTimers, endCall]);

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
    if (call.direction === 'incoming') toneRef.current.startRingtone();
    else toneRef.current.startRingback();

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

  useEffect(() => {
    attachStreamsToElements();
  }, [call, minimized, speakerMuted, remoteStreamVersion, attachStreamsToElements]);

  // Mark call_sessions.status = 'ended' on tab close / refresh using keepalive fetch / sendBeacon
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

  // Native Android AudioFocus coexistence (cellular / WhatsApp call interrupts active Averia call)
  useEffect(() => {
    const onFocus = (e: Event) => {
      const state = (e as CustomEvent)?.detail?.state;
      if (!callRef.current || callRef.current.status === 'ringing') return;
      if (state === 'lost') {
        localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = false; });
        localStreamRef.current?.getVideoTracks().forEach((t) => { t.enabled = false; });
        setCall((prev) => (prev ? { ...prev, status: 'on_hold' } : prev));
        toast.info('Call on Hold (another call active)');
      }
    };
    window.addEventListener('averia:audio-focus', onFocus);
    return () => window.removeEventListener('averia:audio-focus', onFocus);
  }, []);

  // Realtime signaling: Broadcast + postgres_changes
  useEffect(() => {
    if (!user || isTableUnavailableForSession('call_sessions')) return;

    const signalCh = supabase
      .channel('averia-call-signal', { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'incoming_call' }, ({ payload }: any) => {
        void handleIncomingCallPayload(payload);
      })
      .on('broadcast', { event: 'heartbeat' }, ({ payload }: any) => {
        if (payload?.sessionId && payload.sessionId === activeCallIdRef.current && payload.from !== user.id) {
          lastPeerHeartbeatRef.current = Date.now();
        }
      })
      .on('broadcast', { event: 'whiteboard_stroke' }, ({ payload }: any) => {
        if (payload?.sessionId === activeCallIdRef.current && payload?.segment) {
          setWhiteboardOpen(true);
          setRemoteStroke(payload.segment as StrokeSegment);
        }
      })
      .on('broadcast', { event: 'whiteboard_clear' }, ({ payload }: any) => {
        if (payload?.sessionId === activeCallIdRef.current) {
          setRemoteClearTick((t) => t + 1);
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
        async (payload) => {
          const row = payload.new as any;
          const active = callRef.current;
          if (!active || !row || row.id !== active.sessionId) return;

          if (row.offer && !incomingOfferRef.current && active.direction === 'incoming') {
            incomingOfferRef.current = row.offer;
          }

          if (['ended', 'declined', 'missed', 'busy'].includes(row.status)) {
            cleanupMedia(row.status === 'busy' || row.status === 'missed');
            setCall(null);
            void clearCallNotifications();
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

          const pc = pcRef.current;
          if (!pc) return;

          if (active.direction === 'outgoing' && row.answer && !pc.currentRemoteDescription) {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(row.answer));
              await flushPendingIce(pc);
              syncRemoteVideoLive(remoteStreamRef.current);
              stopTonesAndTimers();
              dismissNativeAndDesktopNotifications();
              lastPeerHeartbeatRef.current = Date.now();
              setCall((prev) => (prev ? { ...prev, status: 'active' } : prev));
            } catch {}
          }

          if (Array.isArray(row.ice_candidates) && row.ice_candidates.length > seenIceRef.current) {
            const slice = row.ice_candidates.slice(seenIceRef.current);
            seenIceRef.current = row.ice_candidates.length;
            for (const entry of slice) {
              if (entry?.from === user.id || !entry?.candidate) continue;
              if (pc.remoteDescription) {
                try { await pc.addIceCandidate(new RTCIceCandidate(entry.candidate)); } catch {}
              } else {
                pendingIceRef.current.push(entry.candidate);
              }
            }
          }
        }
      )
      .subscribe();

    return () => {
      signalChRef.current = null;
      supabase.removeChannel(signalCh);
      supabase.removeChannel(dbCh);
    };
  }, [user?.id, cleanupMedia, clearCallNotifications, dismissNativeAndDesktopNotifications, flushPendingIce, handleIncomingCallPayload, stopTonesAndTimers, syncRemoteVideoLive]);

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
        try { (window as any).__AVERIA_DIRECT_CALL__ = null; } catch {}
        dismissNativeAndDesktopNotifications();
        return;
      }

      activeCallIdRef.current = sessionRow.id;
      incomingOfferRef.current = sessionRow.offer ?? null;
      const peer = await resolveCallerProfile(sessionRow.caller_id || detail.caller_id || '');
      const nextState: ActiveCallState = {
        sessionId: sessionRow.id,
        threadId: sessionRow.thread_id || detail.thread_id || '',
        peer,
        callType: sessionRow.call_type === 'video' ? 'video' : 'audio',
        direction: 'incoming',
        status: 'ringing',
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
        }
      } catch {}
    }

    return () => {
      window.removeEventListener('averia:native-call-action', onNative);
    };
  }, [user, endCall, resolveCallerProfile, acceptCall, dismissNativeAndDesktopNotifications]);

  // Poll pc.getStats() every 3s for real-time ping ms, resolution & signal bars
  useEffect(() => {
    if (!call || call.status !== 'active') return;
    const id = window.setInterval(async () => {
      const pc = pcRef.current;
      if (!pc || typeof pc.getStats !== 'function') return;
      try {
        const stats = await pc.getStats();
        let rttMs: number | null = null;
        let resolution: string | null = null;
        stats.forEach((report: any) => {
          if (report.type === 'candidate-pair' && report.state === 'succeeded' && typeof report.currentRoundTripTime === 'number') {
            rttMs = Math.round(report.currentRoundTripTime * 1000);
          }
          if (report.type === 'inbound-rtp' && report.kind === 'video' && report.frameHeight) {
            resolution = `${report.frameHeight}p`;
          }
        });
        const quality: 1 | 2 | 3 = rttMs === null ? 3 : rttMs < 120 ? 3 : rttMs < 280 ? 2 : 1;
        setCallStats({ rttMs, resolution, quality });
      } catch {}
    }, 3000);
    return () => window.clearInterval(id);
  }, [call?.sessionId, call?.status]);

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

    const stream = remoteStreamRef.current?.getTracks().length
      ? remoteStreamRef.current
      : localStreamRef.current;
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
    localStreamRef.current?.getVideoTracks().forEach((t) => { t.enabled = !next && !camOff; });
    if (pcRef.current) {
      await applyVideoBitrateCap(pcRef.current, next ? 120_000 : 1_500_000);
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

  const toggleMute = () => {
    const next = !muted;
    localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    setMuted(next);
  };

  const toggleSpeaker = () => {
    const next = !speakerMuted;
    setSpeakerMuted(next);
    if (remoteAudioRef.current) remoteAudioRef.current.muted = next;
  };

  const toggleCam = () => {
    const next = !camOff;
    localStreamRef.current?.getVideoTracks().forEach((t) => { t.enabled = !next; });
    setCamOff(next);
  };

  const toggleScreenShare = async () => {
    const pc = pcRef.current;
    if (!pc) return;
    if (sharing || isScreenSharingRef.current) {
      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && camTrack) {
        try { await sender.replaceTrack(camTrack); } catch {}
      }
      stopScreenShareStreams();
      return;
    }

    const canGetDisplayMedia = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
    if (!canGetDisplayMedia) {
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

    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = screen;
      const track = screen.getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && track) await sender.replaceTrack(track);
      if (track) {
        track.onended = () => {
          const camTrack = localStreamRef.current?.getVideoTracks()[0];
          const videoSender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
          if (videoSender && camTrack) {
            void videoSender.replaceTrack(camTrack).catch(() => {});
          }
          stopScreenShareStreams();
        };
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
    } catch {
      stopScreenShareStreams();
      toast.info('Screen share cancelled');
    }
  };

  const showActiveVideo = Boolean(call && !minimized && call.callType === 'video' && call.status === 'active');
  const isConferenceGrid = Boolean(call && !minimized && call.status === 'active' && conferencePeers.length >= 2);
  const useContainFit = videoFitMode === 'contain' || (videoFitMode === 'auto' && isRemoteScreenSharing);
  const activeExcludeIds = [
    ...(user?.id ? [user.id] : []),
    ...(call?.peer.userId ? [call.peer.userId] : []),
    ...conferencePeers.map((p) => p.userId),
  ];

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

      {/* In-Call Collaborative Live Sketch / Whiteboard Overlay */}
      <CallWhiteboardOverlay
        open={whiteboardOpen && Boolean(call && call.status === 'active')}
        onClose={() => setWhiteboardOpen(false)}
        remoteStroke={remoteStroke}
        remoteClearTick={remoteClearTick}
        onStroke={(segment) => {
          if (activeCallIdRef.current) {
            signalChRef.current?.send({
              type: 'broadcast',
              event: 'whiteboard_stroke',
              payload: { sessionId: activeCallIdRef.current, segment },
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

      {/* Permanently mounted remote & local <video> elements inside HD Desktop Theater / Mobile Fullscreen wrapper */}
      <div
        className={`fixed inset-0 w-screen h-[100dvh] flex items-center justify-center bg-[#07080d] transition-opacity duration-200 ${
          showActiveVideo ? 'opacity-100 z-[161]' : 'opacity-0 pointer-events-none -z-10'
        }`}
      >
        <div className="relative w-full h-full md:max-w-[960px] md:max-h-[70vh] md:rounded-2xl overflow-hidden md:shadow-2xl md:border md:border-white/10 bg-black flex items-center justify-center">
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted={false}
            controls={false}
            disablePictureInPicture
            poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
            onLoadedMetadata={() => {
              const vid = remoteVideoRef.current;
              vid?.play?.().catch(() => {});
              if (vid && vid.videoWidth > 0) setHasRemoteVideoFrame(true);
            }}
            onPlaying={() => {
              const vid = remoteVideoRef.current;
              if (vid && vid.videoWidth > 0) setHasRemoteVideoFrame(true);
            }}
            onResize={() => {
              const vid = remoteVideoRef.current;
              if (vid && vid.videoWidth > 0) setHasRemoteVideoFrame(true);
            }}
            {...({ 'webkit-playsinline': 'true' } as any)}
            className={`w-full h-full bg-black transition-opacity duration-200 ${
              useContainFit ? 'object-contain' : 'object-cover md:object-contain'
            } ${
              hasRemoteVideoFrame ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          />
          {!hasRemoteVideoFrame && showActiveVideo && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white/75 pointer-events-none">
              <UserAvatar url={call?.peer.avatar} name={call?.peer.name || 'Caller'} size="lg" />
              <p className="text-xs font-medium">Connecting video…</p>
            </div>
          )}
        </div>
      </div>

      <video
        ref={localVideoRef}
        autoPlay
        muted
        playsInline
        controls={false}
        poster=""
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
            <Button size="icon" variant="ghost" className="h-8 w-8 rounded-full" onClick={toggleMute}>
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
              showActiveVideo
                ? 'z-[162] bg-transparent pointer-events-none'
                : 'z-[162] bg-gradient-to-br from-[#0f0b1e] via-[#0b0d17] to-[#07080d]'
            }`}
          >
            {!showActiveVideo && (
              <>
                <div className="pointer-events-none absolute top-1/4 left-1/4 h-72 w-72 rounded-full bg-purple-600/20 blur-3xl" />
                <div className="pointer-events-none absolute bottom-1/4 right-1/4 h-72 w-72 rounded-full bg-emerald-500/15 blur-3xl" />
              </>
            )}

            {isConferenceGrid ? (
              <div className="pointer-events-auto relative z-10 w-full max-w-[1040px] max-h-[72vh] px-4 grid grid-cols-2 md:grid-cols-3 gap-3 overflow-y-auto">
                {/* Local tile */}
                <div className="relative aspect-video rounded-2xl bg-zinc-900 border-2 border-emerald-400/60 overflow-hidden flex flex-col items-center justify-center shadow-xl">
                  <UserAvatar name="You" size="md" />
                  <span className="absolute bottom-2 left-2.5 text-[11px] font-medium text-white bg-black/55 px-2 py-0.5 rounded-full flex items-center gap-1">
                    You {muted && <MicOff className="h-3 w-3 text-red-400" />}
                  </span>
                </div>
                {/* Remote conference participants */}
                {conferencePeers.map((cp) => (
                  <div
                    key={cp.userId}
                    className={`relative aspect-video rounded-2xl bg-zinc-900 overflow-hidden flex flex-col items-center justify-center shadow-xl border-2 transition ${
                      cp.speaking ? 'border-emerald-400 shadow-emerald-500/20' : 'border-white/10'
                    }`}
                  >
                    <UserAvatar url={cp.avatar} name={cp.name} size="md" />
                    <span className="absolute bottom-2 left-2.5 text-[11px] font-medium text-white bg-black/55 px-2 py-0.5 rounded-full flex items-center gap-1 max-w-[85%] truncate">
                      {cp.name} {cp.muted && <MicOff className="h-3 w-3 text-red-400 shrink-0" />}
                    </span>
                  </div>
                ))}
              </div>
            ) : showActiveVideo ? (
              <>
                <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/75 to-transparent" />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/85 to-transparent" />

                {/* Live Captions Bar (only when toggled ON) */}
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
                      ? 'Paused due to another call'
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

            <div className="pointer-events-auto absolute top-3 inset-x-0 z-20 flex items-center justify-between gap-2 px-3 w-full">
              <div className="min-w-0 flex-1 flex items-center gap-1.5 overflow-hidden">
                {showActiveVideo && (
                  <>
                    <div className="min-w-0 px-2.5 py-1.5 rounded-full bg-black/55 backdrop-blur-xl text-xs font-medium text-white flex items-center gap-1.5 border border-white/15 shadow-lg">
                      <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                      <span className="max-w-[92px] sm:max-w-[140px] truncate">{call.peer.name}</span>
                      <span className="font-mono text-emerald-400 shrink-0">{formatDuration(duration)}</span>
                    </div>
                    {(recording || peerRecording) && (
                      <div className="shrink-0 px-2 py-1 rounded-full bg-red-600/85 text-white text-[10px] font-bold flex items-center gap-1 animate-pulse">
                        <Circle className="h-2 w-2 fill-white" /> REC
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => void toggleDataSaver()}
                      title="Toggle Data Saver Audio"
                      className={`shrink-0 px-2 py-1 rounded-full backdrop-blur-md text-[10px] font-mono border flex items-center gap-1 transition ${
                        dataSaver ? 'bg-amber-500/20 border-amber-400/50 text-amber-200' : 'bg-black/50 border-white/15 text-white/85'
                      }`}
                    >
                      <Signal className={`h-3 w-3 shrink-0 ${callStats.quality === 3 ? 'text-emerald-400' : callStats.quality === 2 ? 'text-amber-400' : 'text-red-400'}`} />
                      <span>{callStats.rttMs !== null ? `${callStats.rttMs}ms` : 'Live'}</span>
                      <span className="hidden sm:inline">
                        {callStats.resolution && !dataSaver ? ` · ${callStats.resolution}` : ''}
                        {dataSaver ? ' · Audio Saver' : ''}
                      </span>
                    </button>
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
                  onClick={toggleMute}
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
                    onClick={toggleCam}
                    title={camOff ? 'Turn Camera On' : 'Turn Camera Off'}
                    className={`h-11 w-11 rounded-full flex items-center justify-center transition ${camOff ? 'bg-white text-black' : 'bg-white/15 hover:bg-white/25 text-white'}`}
                  >
                    {camOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
                  </button>
                )}
                {call.callType === 'video' && (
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
                      onClick={() => setWhiteboardOpen((v) => !v)}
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

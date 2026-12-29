import {
  createContext, useContext, useState, useRef, useEffect, useCallback, ReactNode,
} from 'react';
import {
  Phone, PhoneOff, Video, VideoOff, Mic, MicOff, MonitorUp, Minimize2, Maximize2,
  Volume2, VolumeX,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { UserAvatar } from '@/components/UserAvatar';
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
  ],
};

function getMediaConstraints(callType: 'audio' | 'video'): MediaStreamConstraints {
  return {
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: callType === 'video' ? { facingMode: 'user' } : false,
  };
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
  status: 'ringing' | 'active';
}

interface CallContextValue {
  activeCall: ActiveCallState | null;
  startCall: (peer: CallPeer, callType: 'audio' | 'video', threadId: string) => Promise<void>;
  endCall: (reason?: 'ended' | 'declined' | 'missed') => Promise<void>;
}

const CallContext = createContext<CallContextValue>({
  activeCall: null,
  startCall: async () => {},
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
 * Distinct Caller vs Callee tone controller:
 * - Tries real MP3 (`/sounds/ringback.mp3` & `/sounds/ringtone.mp3`) first.
 * - Falls back cleanly to Web Audio API telecom ringback (425 Hz, 1s on / 3s off)
 *   or pleasant two-note mobile ringtone melody (E5 -> G5).
 * - Triggers vibration pattern on mobile for incoming calls.
 */
function createTonePlayer() {
  let ctx: AudioContext | null = null;
  let timer: number | null = null;
  let vibrateTimer: number | null = null;
  let activeOscs: OscillatorNode[] = [];
  let audioEl: HTMLAudioElement | null = null;

  const stop = () => {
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
      // Autoplay blocked or Web Audio unavailable — silent graceful fallback
    }
  };

  const startWebAudioRingback = () => {
    const cycle = () => playTone(425, 0, 1.0, 0.04);
    cycle();
    timer = window.setInterval(cycle, 4000); // 1s on / 3s off
  };

  const startWebAudioRingtone = () => {
    const cycle = () => {
      // Crisp high-volume harmonic bell melody audible from across the room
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
    stop();
    try {
      const el = new Audio('/sounds/ringback.mp3');
      el.loop = true;
      el.volume = 0.3;
      audioEl = el;
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          audioEl = null;
          startWebAudioRingback();
        });
      }
    } catch {
      startWebAudioRingback();
    }
  };

  const startRingtone = () => {
    stop();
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
          audioEl = null;
          startWebAudioRingtone();
        });
      }
    } catch {
      startWebAudioRingtone();
    }
  };

  return { startRingtone, startRingback, stop };
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [call, setCall] = useState<ActiveCallState | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen unsupported or blocked
    }
  };

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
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
  const signalChRef = useRef<any>(null);

  useEffect(() => {
    callRef.current = call;
    activeCallIdRef.current = call?.sessionId ?? null;
  }, [call]);

  // Register native Android FCM token when running inside Capacitor
  useEffect(() => {
    if (user?.id) {
      void registerNativePushToken(user.id);
    }
  }, [user?.id]);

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

  const stopTonesAndTimers = useCallback(() => {
    toneRef.current.stop();
    if (missTimerRef.current !== null) {
      window.clearTimeout(missTimerRef.current);
      missTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    emitSmartChromeOverlay(Boolean(call && !minimized));
    return () => {
      if (call) emitSmartChromeOverlay(false);
    };
  }, [call, minimized]);

  useEffect(() => {
    if (!call || call.status !== 'active') {
      setDuration(0);
      return;
    }
    stopTonesAndTimers();
    const id = window.setInterval(() => setDuration((d) => d + 1), 1000);
    return () => window.clearInterval(id);
  }, [call, stopTonesAndTimers]);

  const cleanupMedia = useCallback(() => {
    stopTonesAndTimers();
    try { pcRef.current?.close(); } catch {}
    pcRef.current = null;

    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    remoteStreamRef.current?.getTracks().forEach((t) => t.stop());
    remoteStreamRef.current = null;

    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;

    incomingOfferRef.current = null;
    pendingIceRef.current = [];
    seenIceRef.current = 0;
    activeCallIdRef.current = null;
    setMuted(false);
    setSpeakerMuted(false);
    setCamOff(false);
    setSharing(false);
    setMinimized(false);
  }, [stopTonesAndTimers]);

  const endCall = useCallback(async (reason: 'ended' | 'declined' | 'missed' = 'ended') => {
    const active = callRef.current;
    const sid = active?.sessionId || activeCallIdRef.current;
    cleanupMedia();
    setCall(null);
    void clearCallNotifications();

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
  }, [cleanupMedia, clearCallNotifications, user]);

  useEffect(() => {
    if (!call || call.status !== 'ringing') {
      stopTonesAndTimers();
      return;
    }
    if (call.direction === 'incoming') toneRef.current.startRingtone();
    else toneRef.current.startRingback();

    missTimerRef.current = window.setTimeout(() => {
      if (callRef.current?.status === 'ringing') {
        toast.info('Call missed');
        void endCall('missed');
      }
    }, 45000);

    return () => stopTonesAndTimers();
  }, [call?.sessionId, call?.status, call?.direction, endCall, stopTonesAndTimers]);

  const attachStreamsToElements = useCallback(() => {
    // Local video is strictly muted to prevent mic echo / loud feedback
    if (localVideoRef.current) {
      localVideoRef.current.muted = true;
      if (localStreamRef.current && localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
    }
    // Only remoteStream attaches to unmuted audio/video outputs
    if (remoteVideoRef.current && remoteStreamRef.current && remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      if (remoteAudioRef.current.srcObject !== remoteStreamRef.current) {
        remoteAudioRef.current.srcObject = remoteStreamRef.current;
      }
      remoteAudioRef.current.muted = speakerMuted;
    }
  }, [speakerMuted]);

  useEffect(() => {
    attachStreamsToElements();
  }, [call, minimized, speakerMuted, attachStreamsToElements]);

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

  const handleIncomingCallPayload = useCallback(async (row: any) => {
    if (!user || !row?.id || row.callee_id !== user.id || row.status !== 'ringing') return;
    // Prevent duplicate ringing for the exact same session
    if (activeCallIdRef.current === row.id) return;
    // Busy on another call
    if (activeCallIdRef.current && activeCallIdRef.current !== row.id) {
      await sb.from('call_sessions').update({ status: 'declined', ended_at: new Date().toISOString() }).eq('id', row.id);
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
  }, [resolveCallerProfile, user]);

  const createPeerConnection = useCallback((sessionId: string) => {
    const pc = new RTCPeerConnection(ICE_SERVERS);
    const remote = new MediaStream();
    remoteStreamRef.current = remote;

    pc.ontrack = (event) => {
      event.streams[0]?.getTracks().forEach((track) => remote.addTrack(track));
      attachStreamsToElements();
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

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        stopTonesAndTimers();
        setCall((prev) => (prev ? { ...prev, status: 'active' } : prev));
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        toast.info('Call connection ended');
        void endCall('ended');
      }
    };

    pcRef.current = pc;
    return pc;
  }, [attachStreamsToElements, endCall, stopTonesAndTimers, user?.id]);

  // Listen for calls via BOTH postgres_changes AND instant Supabase Broadcast
  useEffect(() => {
    if (!user || isTableUnavailableForSession('call_sessions')) return;

    const signalCh = supabase
      .channel('averia-call-signal', { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'incoming_call' }, ({ payload }: any) => {
        void handleIncomingCallPayload(payload);
      })
      .on('broadcast', { event: 'call_ended' }, ({ payload }: any) => {
        if (!payload?.sessionId || payload.sessionId !== activeCallIdRef.current) return;
        toast.info(payload.reason === 'declined' ? 'Call declined' : 'Call ended');
        cleanupMedia();
        setCall(null);
        void clearCallNotifications();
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

          if (['ended', 'declined', 'missed'].includes(row.status)) {
            toast.info(row.status === 'declined' ? 'Call declined' : 'Call ended');
            cleanupMedia();
            setCall(null);
            void clearCallNotifications();
            return;
          }

          const pc = pcRef.current;
          if (!pc) return;

          if (active.direction === 'outgoing' && row.answer && !pc.currentRemoteDescription) {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(row.answer));
              await flushPendingIce(pc);
              stopTonesAndTimers();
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
  }, [user?.id, cleanupMedia, clearCallNotifications, flushPendingIce, handleIncomingCallPayload, stopTonesAndTimers]);

  const startCall = useCallback(async (peer: CallPeer, callType: 'audio' | 'video', threadId: string) => {
    if (!user) return;
    if (isTableUnavailableForSession('call_sessions')) {
      toast.error('Calling backend requires applying the latest Supabase migration.');
      return;
    }
    // Always start from a 100% clean state for repeat calls
    cleanupMedia();

    try {
      const stream = await navigator.mediaDevices.getUserMedia(getMediaConstraints(callType));
      localStreamRef.current = stream;

      const tempId = crypto.randomUUID();
      activeCallIdRef.current = tempId;
      const pc = createPeerConnection(tempId);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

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

      // Broadcast instantaneously so 2nd/3rd/10th repeat calls always ring immediately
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

      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      await flushPendingIce(pc);

      if (pc.signalingState !== 'have-remote-offer') {
        throw new Error(`Unexpected signaling state: ${pc.signalingState}`);
      }

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      await sb
        .from('call_sessions')
        .update({
          status: 'active',
          answer: { type: answer.type, sdp: answer.sdp },
        })
        .eq('id', active.sessionId);

      setCall((prev) => (prev ? { ...prev, status: 'active' } : prev));
    } catch (err: any) {
      toast.error(err?.message || 'Could not establish call');
      await endCall('declined');
    }
  }, [clearCallNotifications, createPeerConnection, endCall, flushPendingIce, stopTonesAndTimers, user]);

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
    if (sharing) {
      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && camTrack) await sender.replaceTrack(camTrack);
      setSharing(false);
      return;
    }
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const track = screen.getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) await sender.replaceTrack(track);
      track.onended = () => setSharing(false);
      setSharing(true);
    } catch {
      toast.error('Screen share cancelled');
    }
  };

  return (
    <CallContext.Provider value={{ activeCall: call, startCall, endCall }}>
      {children}
      {/* Remote-only unmuted audio output (local mic is never looped back) */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      <AnimatePresence>
        {call && minimized && (
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            className="fixed bottom-4 right-4 z-[160] flex items-center gap-3 px-3.5 py-2.5 rounded-2xl bg-[#16171d]/95 border border-white/15 backdrop-blur-xl shadow-2xl"
          >
            <UserAvatar url={call.peer.avatar} name={call.peer.name} size="sm" />
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate max-w-[120px]">{call.peer.name}</p>
              <p className="text-[10px] text-emerald-400 font-mono">
                {call.status === 'active' ? formatDuration(duration) : 'Ringing…'}
              </p>
            </div>
            <Button size="icon" variant="ghost" className="h-8 w-8 rounded-full" onClick={toggleMute}>
              {muted ? <MicOff className="h-3.5 w-3.5 text-red-400" /> : <Mic className="h-3.5 w-3.5" />}
            </Button>
            <Button size="icon" variant="ghost" className="h-8 w-8 rounded-full" onClick={() => setMinimized(false)}>
              <Maximize2 className="h-3.5 w-3.5" />
            </Button>
            <Button size="icon" className="h-8 w-8 rounded-full bg-red-500 hover:bg-red-600 text-white" onClick={() => void endCall('ended')}>
              <PhoneOff className="h-3.5 w-3.5" />
            </Button>
          </motion.div>
        )}

        {call && !minimized && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 w-screen h-[100dvh] z-[160] bg-black overflow-hidden flex flex-col items-center justify-center"
          >
            {/* Full-screen edge-to-edge remote video on active video call */}
            {call.callType === 'video' && call.status === 'active' ? (
              <>
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  className="absolute inset-0 w-full h-full object-cover"
                />
                {/* Subtle gradient scrims for crisp overlay controls */}
                <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/70 to-transparent" />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/80 to-transparent" />

                {/* Corner self-view preview (top-right) */}
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="absolute top-16 right-4 z-20 w-28 h-40 sm:w-40 sm:h-28 rounded-2xl object-cover shadow-2xl border border-white/20 bg-zinc-950 -scale-x-100"
                />

                <div className="absolute top-4 left-4 z-20 px-3 py-1.5 rounded-full bg-black/55 backdrop-blur-md text-xs font-medium text-white flex items-center gap-2 border border-white/10">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="max-w-[140px] truncate">{call.peer.name}</span>
                  <span className="font-mono text-emerald-400">{formatDuration(duration)}</span>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center text-center space-y-5 px-6">
                <div className="relative">
                  <span className="absolute -inset-4 rounded-full bg-emerald-500/20 animate-ping" />
                  <span className="absolute -inset-2 rounded-full bg-emerald-500/25 animate-pulse" />
                  <UserAvatar url={call.peer.avatar} name={call.peer.name} size="lg" />
                </div>
                <div>
                  <h2 className="font-heading text-2xl sm:text-3xl font-bold text-white">{call.peer.name}</h2>
                  {(call.peer.username || call.peer.averiaId) && (
                    <p className="text-xs font-mono text-primary mt-1">
                      {call.peer.username ? `@${call.peer.username}` : ''}
                      {call.peer.username && call.peer.averiaId ? ' · ' : ''}
                      {call.peer.averiaId || ''}
                    </p>
                  )}
                  <p className="text-sm text-white/75 mt-2">
                    {call.direction === 'incoming' && call.status === 'ringing'
                      ? `Incoming ${call.callType} call…`
                      : call.status === 'ringing'
                        ? 'Ringing…'
                        : formatDuration(duration)}
                  </p>
                </div>
              </div>
            )}

            {/* Top-right actions: Fullscreen toggle (laptop/desktop) & PiP */}
            <div className="absolute top-4 right-4 flex items-center gap-2 z-20">
              {call.status === 'active' && (
                <>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="hidden sm:inline-flex h-9 w-9 rounded-full text-white/90 bg-white/10 hover:bg-white/20 backdrop-blur-md"
                    onClick={() => void toggleFullscreen()}
                    title={isFullscreen ? 'Exit Fullscreen' : 'Maximize Fullscreen'}
                    aria-label={isFullscreen ? 'Exit Fullscreen' : 'Maximize Fullscreen'}
                  >
                    {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="rounded-full text-white/90 bg-white/10 hover:bg-white/20 backdrop-blur-md"
                    onClick={() => setMinimized(true)}
                  >
                    <Minimize2 className="h-4 w-4 mr-1.5" /> PiP
                  </Button>
                </>
              )}
            </div>

            {call.direction === 'incoming' && call.status === 'ringing' ? (
              <div className="absolute bottom-14 sm:bottom-16 z-20 flex items-center gap-12">
                <div className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void endCall('declined')}
                    aria-label="Decline call"
                    className="h-16 w-16 rounded-full bg-red-500 hover:bg-red-400 text-white shadow-lg shadow-red-500/40 flex items-center justify-center transition active:scale-95"
                  >
                    <PhoneOff className="h-7 w-7" />
                  </button>
                  <span className="text-xs text-white/90 font-medium">Decline</span>
                </div>

                <div className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void acceptCall()}
                    aria-label="Accept call"
                    className="h-16 w-16 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white shadow-lg shadow-emerald-500/40 animate-pulse flex items-center justify-center transition active:scale-95"
                  >
                    <Phone className="h-7 w-7" />
                  </button>
                  <span className="text-xs text-emerald-300 font-medium">Accept</span>
                </div>
              </div>
            ) : (
              <div className="absolute bottom-8 sm:bottom-10 z-20 flex items-center gap-3 px-5 py-3 rounded-full bg-black/55 border border-white/15 backdrop-blur-xl shadow-2xl">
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
                <button
                  type="button"
                  onClick={() => void endCall('ended')}
                  aria-label="End call"
                  className="h-12 w-12 rounded-full bg-red-500 hover:bg-red-400 text-white shadow-lg shadow-red-500/30 flex items-center justify-center transition active:scale-95"
                >
                  <PhoneOff className="h-5 w-5" />
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </CallContext.Provider>
  );
}

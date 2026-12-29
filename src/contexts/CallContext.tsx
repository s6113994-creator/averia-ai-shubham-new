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
import { toast } from 'sonner';

const sb = supabase as any;

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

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
 * Lightweight Web Audio API ringtone / ringback tone controller (zero external MP3s).
 * Gracefully handles browser autoplay restrictions.
 */
function createTonePlayer() {
  let ctx: AudioContext | null = null;
  let timer: number | null = null;
  let activeOscs: OscillatorNode[] = [];

  const stop = () => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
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

  const playBurst = (freqs: number[], durationSec: number, gainVal: number) => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      if (!ctx || ctx.state === 'closed') ctx = new AudioCtx();
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(gainVal, ctx.currentTime + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationSec);
      gain.connect(ctx.destination);

      const oscs = freqs.map((f) => {
        const osc = ctx!.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        osc.connect(gain);
        osc.start();
        osc.stop(ctx!.currentTime + durationSec + 0.02);
        return osc;
      });
      activeOscs = oscs;
    } catch {
      // Autoplay blocked or AudioContext unavailable — silent graceful fallback
    }
  };

  const startRingtone = () => {
    stop();
    const cycle = () => {
      playBurst([440, 480], 0.9, 0.14);
      window.setTimeout(() => {
        if (timer !== null) playBurst([440, 480], 0.55, 0.12);
      }, 1050);
    };
    cycle();
    timer = window.setInterval(cycle, 3200);
  };

  const startRingback = () => {
    stop();
    const cycle = () => playBurst([425, 450], 0.75, 0.06);
    cycle();
    timer = window.setInterval(cycle, 3000);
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
  const [duration, setDuration] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const callRef = useRef<ActiveCallState | null>(null);
  const incomingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const seenIceRef = useRef<number>(0);
  const toneRef = useRef(createTonePlayer());
  const missTimerRef = useRef<number | null>(null);

  useEffect(() => { callRef.current = call; }, [call]);

  // Clear stuck "Incoming call" notifications automatically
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

  // Hide mobile floating sidebar trigger while call overlay is active & not minimized
  useEffect(() => {
    emitSmartChromeOverlay(Boolean(call && !minimized));
    return () => {
      if (call) emitSmartChromeOverlay(false);
    };
  }, [call, minimized]);

  // Call duration timer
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
    remoteStreamRef.current = null;
    incomingOfferRef.current = null;
    pendingIceRef.current = [];
    seenIceRef.current = 0;
    setMuted(false);
    setSpeakerMuted(false);
    setCamOff(false);
    setSharing(false);
    setMinimized(false);
  }, [stopTonesAndTimers]);

  const endCall = useCallback(async (reason: 'ended' | 'declined' | 'missed' = 'ended') => {
    const active = callRef.current;
    cleanupMedia();
    setCall(null);
    void clearCallNotifications();
    if (!active || isTableUnavailableForSession('call_sessions')) return;
    const { error } = await sb
      .from('call_sessions')
      .update({ status: reason, ended_at: new Date().toISOString() })
      .eq('id', active.sessionId);
    if (error) markTableUnavailableIf404('call_sessions', error);
    if (user) {
      void logUserActivity({
        userId: user.id,
        category: 'call',
        action: `call_${reason}`,
        summary: `${active.callType === 'video' ? 'Video' : 'Audio'} call with ${active.peer.name} (${reason})`,
      });
    }
  }, [cleanupMedia, clearCallNotifications, user]);

  // Ringing / Ringback tones + 45s auto-miss timeout
  useEffect(() => {
    if (!call || call.status !== 'ringing') {
      stopTonesAndTimers();
      return;
    }
    if (call.direction === 'incoming') {
      toneRef.current.startRingtone();
    } else {
      toneRef.current.startRingback();
    }
    missTimerRef.current = window.setTimeout(() => {
      if (callRef.current?.status === 'ringing') {
        toast.info('Call missed');
        void endCall('missed');
      }
    }, 45000);

    return () => stopTonesAndTimers();
  }, [call?.sessionId, call?.status, call?.direction, endCall, stopTonesAndTimers]);

  const attachStreamsToElements = useCallback(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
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
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {}
    }
  }, []);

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

  // Listen for incoming calls and signaling updates via Supabase Realtime
  useEffect(() => {
    if (!user || isTableUnavailableForSession('call_sessions')) return;

    const channel = supabase
      .channel(`calls-${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'call_sessions', filter: `callee_id=eq.${user.id}` },
        async (payload) => {
          const row = payload.new as any;
          if (!row || row.status !== 'ringing') return;
          if (callRef.current) {
            await sb.from('call_sessions').update({ status: 'declined', ended_at: new Date().toISOString() }).eq('id', row.id);
            return;
          }

          // Fetch real caller profile via safe RPC (never leaks email)
          let peer: CallPeer = { userId: row.caller_id, name: 'Incoming Caller', avatar: null, averiaId: null };
          try {
            const rpc = await sb.rpc('get_public_profiles', { user_ids: [row.caller_id] });
            const p = !rpc.error && Array.isArray(rpc.data) ? rpc.data[0] : null;
            if (p) {
              peer = {
                userId: row.caller_id,
                name: p.display_name || p.full_name || (p.username ? `@${p.username}` : 'Incoming Caller'),
                username: p.username ?? null,
                avatar: p.avatar_url ?? null,
                averiaId: p.averia_id ?? null,
              };
            } else {
              const { data: prof } = await sb
                .from('profiles')
                .select('display_name, full_name, username, avatar_url, averia_id')
                .eq('user_id', row.caller_id)
                .maybeSingle();
              if (prof) {
                peer = {
                  userId: row.caller_id,
                  name: prof.display_name || prof.full_name || (prof.username ? `@${prof.username}` : 'Incoming Caller'),
                  username: prof.username ?? null,
                  avatar: prof.avatar_url ?? null,
                  averiaId: prof.averia_id ?? null,
                };
              }
            }
          } catch {}

          incomingOfferRef.current = row.offer ?? null;
          setCall({
            sessionId: row.id,
            threadId: row.thread_id,
            peer,
            callType: row.call_type === 'video' ? 'video' : 'audio',
            direction: 'incoming',
            status: 'ringing',
          });
        }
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
                try {
                  await pc.addIceCandidate(new RTCIceCandidate(entry.candidate));
                } catch {}
              } else {
                pendingIceRef.current.push(entry.candidate);
              }
            }
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, cleanupMedia, clearCallNotifications, flushPendingIce, stopTonesAndTimers]);

  const startCall = useCallback(async (peer: CallPeer, callType: 'audio' | 'video', threadId: string) => {
    if (!user) return;
    if (isTableUnavailableForSession('call_sessions')) {
      toast.error('Calling backend requires applying the latest Supabase migration.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === 'video',
      });
      localStreamRef.current = stream;

      const tempId = crypto.randomUUID();
      const pc = createPeerConnection(tempId);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const { data: sessionRow, error } = await sb
        .from('call_sessions')
        .insert({
          id: tempId,
          thread_id: threadId,
          caller_id: user.id,
          callee_id: peer.userId,
          call_type: callType,
          status: 'ringing',
          offer: { type: offer.type, sdp: offer.sdp },
        })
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
      // Ensure we have the latest SDP offer before creating answer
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

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: active.callType === 'video',
      });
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
            className="fixed inset-0 z-[160] bg-black/90 backdrop-blur-xl flex flex-col items-center justify-center p-4"
          >
            {/* Top bar */}
            <div className="absolute top-4 left-4 right-4 flex items-center justify-between z-10">
              <div className="flex items-center gap-2 text-xs text-white/80 px-3 py-1.5 rounded-full bg-white/10 backdrop-blur">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>Encrypted WebRTC {call.callType === 'video' ? 'Video' : 'Audio'}</span>
              </div>
              {call.status === 'active' && (
                <Button size="sm" variant="ghost" className="rounded-full text-white/85 bg-white/10 hover:bg-white/20" onClick={() => setMinimized(true)}>
                  <Minimize2 className="h-4 w-4 mr-1.5" /> PiP
                </Button>
              )}
            </div>

            {/* Video Stage / Avatar Stage */}
            {call.callType === 'video' && call.status === 'active' ? (
              <div className="relative w-full max-w-5xl aspect-video rounded-3xl overflow-hidden bg-zinc-950 border border-white/10 shadow-2xl">
                <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="absolute bottom-4 right-4 w-28 sm:w-44 aspect-video rounded-2xl object-cover border-2 border-white/30 shadow-2xl bg-black -scale-x-100"
                />
                <div className="absolute top-4 left-4 px-3 py-1.5 rounded-full bg-black/60 backdrop-blur text-xs font-medium text-white flex items-center gap-2">
                  <span>{call.peer.name}</span>
                  <span className="font-mono text-emerald-400">{formatDuration(duration)}</span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center text-center space-y-5">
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

            {/* Controls */}
            {call.direction === 'incoming' && call.status === 'ringing' ? (
              <div className="mt-10 flex items-center gap-10">
                <div className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void endCall('declined')}
                    aria-label="Decline call"
                    className="h-16 w-16 rounded-full bg-red-500 hover:bg-red-600 text-white shadow-lg shadow-red-500/30 flex items-center justify-center transition active:scale-95"
                  >
                    <PhoneOff className="h-7 w-7" />
                  </button>
                  <span className="text-xs text-white/75 font-medium">Decline</span>
                </div>

                <div className="flex flex-col items-center gap-2">
                  <div className="relative">
                    <span className="absolute inset-0 rounded-full bg-emerald-400/50 animate-ping" />
                    <button
                      type="button"
                      onClick={() => void acceptCall()}
                      aria-label="Accept call"
                      className="relative h-16 w-16 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white shadow-lg shadow-emerald-500/40 flex items-center justify-center transition active:scale-95"
                    >
                      <Phone className="h-7 w-7" />
                    </button>
                  </div>
                  <span className="text-xs text-emerald-300 font-medium">Accept</span>
                </div>
              </div>
            ) : (
              <div className="mt-8 flex items-center gap-3 px-5 py-3 rounded-full bg-white/10 border border-white/15 backdrop-blur-xl">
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
                  className="h-12 w-12 rounded-full bg-red-500 hover:bg-red-600 text-white shadow-lg shadow-red-500/30 flex items-center justify-center transition active:scale-95"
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

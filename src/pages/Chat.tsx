import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Send, ArrowLeft, ArrowDown, Search, Plus, Image as ImageIcon, FileText, Mic, ShieldCheck,
  Lock, MoreVertical, Paperclip, X, CheckCheck, Check, Pin, Square, Loader2, Reply,
  MessageSquarePlus, Users, Flame, Radio, BellOff, Archive, Bookmark, Clock,
  PenLine, Languages, CalendarPlus, Smile, Bot, MonitorPlay, MapPin, Download,
  Megaphone, ShieldAlert, FileDown, Phone, Video, EyeOff, Eye, KeyRound, AlarmClock,
  Forward, Share2, CheckSquare, Play, Pause, Copy, Trash2, UserX, Info, ChevronDown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem,
} from '@/components/ui/context-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { UserAvatar } from '@/components/UserAvatar';
import { NewChatModal, type ChatProfile, type GroupCreatePayload } from '@/components/chat/NewChatModal';
import { GroupInfoDrawer, type GroupThreadInfo } from '@/components/chat/GroupInfoDrawer';
import { ChatMedia, MediaLightbox, AudioWave } from '@/components/chat/ChatMedia';
import { ChatAIAssistant } from '@/components/chat/ChatAIAssistant';
import { ChatCanvas } from '@/components/chat/ChatCanvas';
import { EscrowDialog } from '@/components/chat/EscrowDialog';
import { CallHistoryList } from '@/components/chat/CallHistoryList';
import { ContactInfoDrawer } from '@/components/chat/ContactInfoDrawer';
import { ForwardMessageModal } from '@/components/chat/ForwardMessageModal';
import { useAuth } from '@/hooks/useAuth';
import { useCall } from '@/contexts/CallContext';
import { useIsMobile } from '@/hooks/use-mobile';
import { supabase } from '@/integrations/supabase/client';
import { isTableUnavailableForSession, markTableUnavailableIf404 } from '@/lib/supabaseTableGuard';
import { emitSmartChromeOverlay, logUserActivity, pushUserNotification } from '@/lib/activityLedger';
import { useScope } from '@/lib/scope';
import { askAveria } from '@/lib/averiaChat';
import { exportEncryptedJson, exportPrintablePdf, downloadIcs } from '@/lib/exportThread';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';

const sb = supabase as any;
const ACTIVE_THREAD_KEY = 'averia_active_thread_id';

function ChatPortalModal({
  open,
  onOpenChange,
  title,
  description,
  maxWidthClass = 'max-w-md',
  children,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  maxWidthClass?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  if (!open) return null;

  return createPortal(
    <div
      data-chat-modal="true"
      data-no-global-motion
      style={{ transform: 'none', translate: 'none', transition: 'none' }}
      className="chat-modal-locked fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={() => onOpenChange(false)}
      role="dialog"
      aria-modal="true"
    >
      <div
        data-chat-modal="true"
        data-no-global-motion
        style={{ transform: 'none', translate: 'none', transition: 'none' }}
        onClick={(e) => e.stopPropagation()}
        className={`chat-modal-locked relative w-full ${maxWidthClass} max-h-[85vh] overflow-y-auto my-auto rounded-2xl bg-[#10121b]/95 border border-white/10 p-6 shadow-2xl thin-scroll space-y-4`}
      >
        <button
          type="button"
          data-no-dark
          data-no-global-motion
          onClick={() => onOpenChange(false)}
          aria-label="Close"
          className="absolute right-4 top-4 h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-white hover:bg-white/10 transition"
        >
          <X className="h-4 w-4" />
        </button>
        <div className="space-y-1 pr-6">
          <h2 className="text-sm font-semibold flex items-center gap-2 text-foreground">{title}</h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

interface ChatMsg {
  id: string; sender_id: string; receiver_id: string; content: string; kind: string;
  media_url: string | null; metadata: any; reply_to: string | null; read: boolean;
  self_destruct: boolean; viewed_at: string | null; created_at: string;
}
interface ContactRow {
  contact_id: string; pinned: boolean; muted: boolean; archived: boolean;
  guard: boolean; disappear_seconds: number; status?: 'pending' | 'accepted' | 'blocked';
}
interface Contact {
  userId: string; name: string; avatar?: string | null; averiaId?: string | null;
  last: string; lastAt: string | null; unread: number; hasVault: boolean; row?: ContactRow;
}
interface Bookmark { id: string; label: string; content: string | null; message_id: string | null }

const MEDIA_KINDS = ['image', 'video', 'voice', 'file'];
const URL_RE = /https?:\/\/[^\s]+/gi;

const fmt = (d: string | null) => {
  if (!d) return '';
  const diff = Date.now() - new Date(d).getTime();
  const m = Math.floor(diff / 60000), h = Math.floor(diff / 3600000), day = Math.floor(diff / 86400000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  if (h < 24) return `${h}h`;
  if (day < 7) return `${day}d`;
  return new Date(d).toLocaleDateString();
};

const preview = (m: ChatMsg | undefined) => {
  if (!m) return 'Tap to start a secure thread';
  if (m.kind === 'image') return '📷 Photo';
  if (m.kind === 'video') return '🎬 Video';
  if (m.kind === 'file') return '📄 Document';
  if (m.kind === 'voice') return '🎙 Voice note';
  if (m.kind === 'location') return '📍 Location';
  if (m.kind === 'vault' || m.kind === 'vault_burned') return '🔒 Encrypted one-time code';
  if (m.kind === 'pin') return '📌 Pinned workspace item';
  if (m.kind === 'deal') return '🤝 Escrow agreement';
  return m.content;
};

/** Best-effort natural date detection for the AI task scheduler. */
function detectDate(text: string): Date | null {
  const t = text.toLowerCase();
  const time = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  const base = new Date();
  let matched = false;
  if (/\btomorrow\b/.test(t)) { base.setDate(base.getDate() + 1); matched = true; }
  else if (/\btoday\b|\btonight\b/.test(t)) { matched = true; }
  else {
    const dm = t.match(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/);
    if (dm) {
      base.setDate(Number(dm[1])); base.setMonth(Number(dm[2]) - 1);
      if (dm[3]) base.setFullYear(Number(dm[3].length === 2 ? `20${dm[3]}` : dm[3]));
      matched = true;
    }
  }
  if (time) {
    let h = Number(time[1]) % 12;
    if (time[3] === 'pm') h += 12;
    base.setHours(h, Number(time[2] ?? 0), 0, 0);
    matched = true;
  }
  return matched ? base : null;
}

export default function Chat() {
  const { user, loading: authLoading } = useAuth();
  const { startCall, startGroupCall } = useCall();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const scope = useScope();
  const isJoint = scope.isJoint && !!scope.workspaceId;
  const table = isJoint ? 'joint_workspace_chats' : 'user_personal_chats';
  const envTag = isJoint ? `joint:${scope.workspaceId}` : 'personal';

  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [profiles, setProfiles] = useState<Record<string, ChatProfile>>({});
  const [rows, setRows] = useState<ContactRow[]>([]);
  const [active, setActive] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_THREAD_KEY) || localStorage.getItem('averia.chat.activeThreadId');
    } catch {
      return null;
    }
  });
  const [text, setText] = useState('');
  const [listQuery, setListQuery] = useState('');
  const [threadQuery, setThreadQuery] = useState('');
  const [showThreadSearch, setShowThreadSearch] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unread' | 'calls' | 'requests' | 'vault' | 'pinned' | 'work' | 'personal'>('all');
  const [panicBlur, setPanicBlur] = useState(false);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [vaultPinOpen, setVaultPinOpen] = useState(false);
  const [vaultPinInput, setVaultPinInput] = useState('');
  const [hdMedia, setHdMedia] = useState(true);
  const [loading, setLoading] = useState(true);
  const [newChat, setNewChat] = useState(false);
  const [online, setOnline] = useState<string[]>([]);
  const [typingFrom, setTypingFrom] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMsg | null>(null);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [vaultCode, setVaultCode] = useState('');
  const [mediaOpen, setMediaOpen] = useState(false);
  const [mediaTab, setMediaTab] = useState<'visual' | 'voice' | 'vault'>('visual');
  const [pinPickerOpen, setPinPickerOpen] = useState(false);
  const [pinItems, setPinItems] = useState<any[]>([]);
  const [verifying, setVerifying] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [recording, setRecording] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<{
    id: string;
    file: File;
    kind: 'image' | 'video' | 'file' | 'voice';
    previewUrl: string | null;
    extra?: any;
  }[]>([]);
  const [openMenuMsgId, setOpenMenuMsgId] = useState<string | null>(null);
  const [tappedMsgId, setTappedMsgId] = useState<string | null>(null);
  const [plusOpen, setPlusOpen] = useState(false);
  const [lightbox, setLightbox] = useState<ChatMsg | null>(null);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [showBookmarks, setShowBookmarks] = useState(true);
  const [broadcasts, setBroadcasts] = useState<any[]>([]);
  const [groups, setGroups] = useState<GroupThreadInfo[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [groupMsgs, setGroupMsgs] = useState<any[]>([]);
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [groupPrefs, setGroupPrefs] = useState<Record<string, { muted?: boolean; guard?: boolean }>>({});
  const [quickReplies, setQuickReplies] = useState<string[]>([]);
  const [smartRepliesOn, setSmartRepliesOn] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('averia.chat.smartReplies');
      return saved === null ? true : saved === 'true';
    } catch { return true; }
  });
  const [replySetIdx, setReplySetIdx] = useState(0);
  const [contactInfoOpen, setContactInfoOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [forwardTargets, setForwardTargets] = useState<ChatMsg[]>([]);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [scrolledUnread, setScrolledUnread] = useState(0);
  const [translate, setTranslate] = useState(false);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [canvasOpen, setCanvasOpen] = useState(false);
  const [escrowOpen, setEscrowOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportPwd, setExportPwd] = useState('');
  const [massOpen, setMassOpen] = useState(false);
  const [massSel, setMassSel] = useState<string[]>([]);
  const [massText, setMassText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const scrollWrapRef = useRef<HTMLDivElement>(null);
  const msgMenuRef = useRef<HTMLDivElement>(null);
  const prevActiveForScrollRef = useRef<string | null>(null);
  const prevThreadLenRef = useRef<number>(0);
  const initialOpenUntilRef = useRef<number>(0);
  const imgInput = useRef<HTMLInputElement>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<BlobPart[]>([]);
  const typingCh = useRef<any>(null);
  const chatBroadcastCh = useRef<any>(null);
  const realtimeStatusLogged = useRef<Set<string>>(new Set());
  const latestMsgAtRef = useRef<string | null>(null);

  useEffect(() => { if (!authLoading && !user) navigate('/auth'); }, [user, authLoading, navigate]);

  // Persist activeThreadId across browser tab switches & reloads
  useEffect(() => {
    try {
      if (active) localStorage.setItem(ACTIVE_THREAD_KEY, active);
    } catch {}
    setSelectMode(false);
    setSelectedIds([]);
    setShowScrollDown(false);
    setScrolledUnread(0);
    setOpenMenuMsgId(null);
    setTappedMsgId(null);
  }, [active]);

  // Close vertical message action popup on outside click or Escape
  useEffect(() => {
    if (!openMenuMsgId) return;
    const onDown = (e: MouseEvent) => {
      if (msgMenuRef.current && !msgMenuRef.current.contains(e.target as Node)) {
        setOpenMenuMsgId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuMsgId(null);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenuMsgId]);

  useEffect(() => {
    try { localStorage.setItem('averia.chat.smartReplies', String(smartRepliesOn)); } catch {}
  }, [smartRepliesOn]);

  // Panic Blur keyboard shortcut: Ctrl/Cmd + Shift + B
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setPanicBlur((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* ---------------- isolated load per environment ---------------- */
  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    let q = sb.from(table).select('*').order('created_at', { ascending: true });
    if (isJoint) q = q.eq('workspace_id', scope.workspaceId);
    const [{ data: mrows }, { data: cts }, { data: bms }, notesRes] = await Promise.all([
      q,
      sb.from('chat_contacts').select('*').eq('owner_id', user.id).eq('environment_context', envTag),
      sb.from('chat_bookmarks').select('*').eq('user_id', user.id).eq('environment_context', envTag),
      isTableUnavailableForSession('notifications')
        ? Promise.resolve({ data: [], error: null })
        : sb.from('notifications').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(5),
    ]);
    if (notesRes?.error) {
      markTableUnavailableIf404('notifications', notesRes.error);
    }
    const notes = ((notesRes?.data ?? []) as any[]).filter((n) => !(n.type === 'call' && (n.read || n.is_read)));
    const list: ChatMsg[] = (mrows ?? []) as ChatMsg[];
    const contactRows: ContactRow[] = ((cts ?? []) as any[])
      .map((r) => ({ ...r, contact_id: r.contact_id || r.contact_user_id }))
      .filter((r) => Boolean(r.contact_id));
    setMsgs(list);
    setRows(contactRows);
    setBookmarks((bms ?? []) as Bookmark[]);
    setBroadcasts(notes ?? []);
    const ids = new Set<string>(contactRows.map((r) => r.contact_id));
    list.forEach((m) => { ids.add(m.sender_id); ids.add(m.receiver_id); });
    ids.delete(user.id);
    if (ids.size) {
      const idArray = Array.from(ids);
      let resolved: any[] = [];
      try {
        const rpcRes = await sb.rpc('get_public_profiles', { user_ids: idArray });
        if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
          resolved = rpcRes.data;
        }
      } catch {}
      if (resolved.length === 0) {
        const { data: pr } = await sb
          .from('profiles')
          .select('user_id, full_name, display_name, username, avatar_url, averia_id, online_status')
          .in('user_id', idArray);
        resolved = pr ?? [];
      }
      setProfiles((prev) => ({
        ...prev,
        ...Object.fromEntries(resolved.map((p: any) => [p.user_id, p])),
      }));
    } else setProfiles({});
    setLoading(false);
  }, [user, table, isJoint, scope.workspaceId, envTag]);

  useEffect(() => {
    setMsgs([]); setProfiles({}); setRows([]); setRevealed({}); setBookmarks([]);
    loadAll();
  }, [loadAll]);

  /* ---------------- realtime: postgres_changes + broadcast + presence + typing ---------------- */
  const upsertIncomingMsg = useCallback((row: ChatMsg) => {
    if (!user || !row?.id) return;
    if (isJoint && (row as any).workspace_id !== scope.workspaceId) return;
    if (!isJoint && row.sender_id !== user.id && row.receiver_id !== user.id) return;

    setMsgs((prev) => {
      if (prev.some((m) => m.id === row.id)) return prev;
      if (row.sender_id === user.id) {
        const tmpIdx = prev.findIndex(
          (m) => m.id.startsWith('tmp-') && m.receiver_id === row.receiver_id && m.content === row.content
        );
        if (tmpIdx >= 0) {
          const copy = [...prev];
          copy[tmpIdx] = row;
          return copy;
        }
      }
      return [...prev, row];
    });

    const peerId = row.sender_id === user.id ? row.receiver_id : row.sender_id;
    if (peerId && peerId !== user.id) {
      setProfiles((curr) => {
        if (curr[peerId]) return curr;
        void (async () => {
          try {
            const rpc = await sb.rpc('get_public_profiles', { user_ids: [peerId] });
            if (!rpc.error && Array.isArray(rpc.data) && rpc.data[0]) {
              setProfiles((p2) => ({ ...p2, [peerId]: rpc.data[0] }));
            }
          } catch {}
        })();
        return curr;
      });
    }
  }, [user, isJoint, scope.workspaceId]);

  useEffect(() => {
    const last = msgs[msgs.length - 1];
    if (last?.created_at && !last.id.startsWith('tmp-')) {
      latestMsgAtRef.current = last.created_at;
    }
  }, [msgs]);

  useEffect(() => {
    if (!user) return;
    const logStatusOnce = (label: string, status: string) => {
      if (!['SUBSCRIBED', 'CHANNEL_ERROR', 'TIMED_OUT'].includes(status)) return;
      const key = `${label}:${status}`;
      if (realtimeStatusLogged.current.has(key)) return;
      realtimeStatusLogged.current.add(key);
      console.info(`[Averia Realtime] ${label}: ${status}`);
    };

    const ch = supabase.channel(`chat-sync-${user.id}-${envTag}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table }, (p: any) => {
        upsertIncomingMsg(p.new as ChatMsg);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table }, (p: any) => {
        const row = p.new as ChatMsg;
        if (!row) return;
        if (isJoint && (row as any).workspace_id !== scope.workspaceId) return;
        if (!isJoint && row.sender_id !== user.id && row.receiver_id !== user.id) return;
        setMsgs((prev) => {
          const i = prev.findIndex((m) => m.id === row.id);
          if (i >= 0) {
            const copy = [...prev];
            copy[i] = row;
            return copy;
          }
          return [...prev, row];
        });
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table }, (p: any) => {
        const row = p.old as ChatMsg;
        if (!row?.id) return;
        setMsgs((prev) => prev.filter((m) => m.id !== row.id));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_contacts' }, (p: any) => {
        const row = (p.new ?? p.old) as any;
        if (!row || row.owner_id !== user.id || row.environment_context !== envTag) return;
        const normId = row.contact_id || row.contact_user_id;
        if (!normId) return;
        const normalized = { ...row, contact_id: normId };
        setRows((prev) => {
          if (p.eventType === 'DELETE') return prev.filter((r) => r.contact_id !== normId);
          const i = prev.findIndex((r) => r.contact_id === normId);
          if (i >= 0) { const c = [...prev]; c[i] = normalized; return c; }
          return [...prev, normalized];
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_bookmarks' }, () => {
        sb.from('chat_bookmarks').select('*').eq('user_id', user.id).eq('environment_context', envTag)
          .then(({ data }: any) => setBookmarks(data ?? []));
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, (p: any) => {
        setBroadcasts((b) => [p.new, ...b].slice(0, 5));
      })
      .subscribe((status) => logStatusOnce('chat-sync', status));

    // Dedicated instant broadcast channel (<100ms delivery bypassing RLS delay)
    const bcast = supabase.channel('averia-chat-sync', { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'new_message' }, ({ payload }: any) => {
        if (payload?.id) upsertIncomingMsg(payload as ChatMsg);
      })
      .subscribe((status) => logStatusOnce('averia-chat-sync', status));
    chatBroadcastCh.current = bcast;

    const pres = supabase.channel('averia-presence', { config: { presence: { key: user.id } } })
      .on('presence', { event: 'sync' }, () => setOnline(Object.keys(pres.presenceState())))
      .subscribe(async (s) => { if (s === 'SUBSCRIBED') await pres.track({ at: Date.now() }); });

    const typing = supabase.channel(`typing-${envTag}`)
      .on('broadcast', { event: 'typing' }, ({ payload }: any) => {
        if (payload?.from === user.id) return;
        setTypingFrom(payload.from);
        setTimeout(() => setTypingFrom((f) => (f === payload.from ? null : f)), 2500);
      })
      .subscribe();
    typingCh.current = typing;

    return () => {
      chatBroadcastCh.current = null;
      supabase.removeChannel(ch);
      supabase.removeChannel(bcast);
      supabase.removeChannel(pres);
      supabase.removeChannel(typing);
    };
  }, [user, table, envTag, isJoint, scope.workspaceId, upsertIncomingMsg]);

  /* ---------------- 3s silent background sync while visible & thread open ---------------- */
  useEffect(() => {
    if (!user || !active) return;
    let timer: number | null = null;

    const syncNew = async () => {
      if (document.visibilityState !== 'visible') return;
      const since = latestMsgAtRef.current;
      let q = sb.from(table).select('*').order('created_at', { ascending: true }).limit(40);
      if (isJoint) q = q.eq('workspace_id', scope.workspaceId);
      if (since) q = q.gt('created_at', since);
      const { data, error } = await q;
      if (error || !Array.isArray(data) || data.length === 0) return;
      (data as ChatMsg[]).forEach((row) => upsertIncomingMsg(row));
    };

    const start = () => {
      if (timer !== null) window.clearInterval(timer);
      if (document.visibilityState === 'visible') {
        timer = window.setInterval(() => { void syncNew(); }, 3000);
      }
    };

    start();
    document.addEventListener('visibilitychange', start);
    return () => {
      document.removeEventListener('visibilitychange', start);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [user, active, table, isJoint, scope.workspaceId, upsertIncomingMsg]);

  /* ---------------- disappearing message sweeper ---------------- */
  useEffect(() => {
    const tick = async () => {
      const now = Date.now();
      const dead = msgs.filter((m) => m.metadata?.expires_at && new Date(m.metadata.expires_at).getTime() < now);
      if (!dead.length) return;
      setMsgs((p) => p.filter((m) => !dead.some((d) => d.id === m.id)));
      const mine = dead.filter((m) => m.sender_id === user?.id).map((m) => m.id);
      if (mine.length) await sb.from(table).delete().in('id', mine);
    };
    const id = setInterval(tick, 20000);
    tick();
    return () => clearInterval(id);
  }, [msgs, table, user?.id]);

  const rowFor = useCallback((id: string) => rows.find((r) => r.contact_id === id), [rows]);

  /* ---------------- derived contact list (strictly deduplicated by normalized userId) ---------------- */
  const contacts: Contact[] = useMemo(() => {
    if (!user) return [];
    const selfNorm = user.id.trim().toLowerCase();
    const map = new Map<string, { canonicalId: string; msgs: ChatMsg[]; row?: ChatContactRow }>();

    rows.forEach((r) => {
      const rawId = String(r.contact_id || '').trim();
      const normId = rawId.toLowerCase();
      if (!normId || normId === selfNorm) return;
      const existing = map.get(normId);
      if (!existing) {
        map.set(normId, { canonicalId: rawId, msgs: [], row: r });
      } else {
        const prevTime = new Date(existing.row?.updated_at || existing.row?.created_at || 0).getTime();
        const nextTime = new Date(r.updated_at || r.created_at || 0).getTime();
        if (nextTime >= prevTime) {
          existing.row = r;
          existing.canonicalId = rawId;
        }
      }
    });

    msgs.forEach((m) => {
      const rawPeer = m.sender_id === user.id ? m.receiver_id : m.sender_id;
      const normPeer = String(rawPeer || '').trim().toLowerCase();
      if (!normPeer || normPeer === selfNorm) return;
      let entry = map.get(normPeer);
      if (!entry) {
        entry = { canonicalId: String(rawPeer).trim(), msgs: [] };
        map.set(normPeer, entry);
      }
      entry.msgs.push(m);
    });

    const out: Contact[] = Array.from(map.values()).map(({ canonicalId, msgs: list, row }) => {
      const p = profiles[canonicalId] ?? profiles[canonicalId.toLowerCase()];
      const sortedList =
        list.length > 1
          ? [...list].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
          : list;
      const last = sortedList[sortedList.length - 1];
      return {
        userId: canonicalId,
        name: p?.display_name || p?.full_name || (p?.username ? `@${p.username}` : 'Averia User'),
        avatar: p?.avatar_url,
        averiaId: p?.averia_id,
        last: preview(last),
        lastAt: last?.created_at ?? null,
        unread: sortedList.filter((m) => m.receiver_id === user.id && !m.read).length,
        hasVault: sortedList.some((m) => m.kind === 'vault' || m.kind === 'vault_burned'),
        row: row ?? rows.find((r) => r.contact_id.trim().toLowerCase() === canonicalId.toLowerCase()),
      };
    });
    const t = listQuery.trim().toLowerCase();
    return out
      .filter((c) => {
        if (filter === 'pinned') return Boolean(c.row?.pinned);
        if (filter === 'unread') return c.unread > 0;
        if (filter === 'vault') return c.hasVault;
        if (filter === 'requests') return c.row?.status === 'pending';
        if (filter === 'work') return isJoint;
        if (filter === 'personal') return !isJoint && !c.row?.archived;
        return !c.row?.archived;
      })
      .filter((c) => !t || c.name.toLowerCase().includes(t) || (c.averiaId ?? '').toLowerCase().includes(t))
      .sort((a, b) => {
        if (!!a.row?.pinned !== !!b.row?.pinned) return a.row?.pinned ? -1 : 1;
        return new Date(b.lastAt ?? 0).getTime() - new Date(a.lastAt ?? 0).getTime();
      });
  }, [msgs, profiles, rows, user, listQuery, filter]);

  const activeGroup = useMemo(
    () => groups.find((g) => g.id === activeGroupId) ?? null,
    [groups, activeGroupId]
  );
  const isGroupThread = Boolean(activeGroup && !active);
  const activeThreadKey = active ? `dm:${active}` : activeGroupId ? `group:${activeGroupId}` : null;

  // Smart Chrome: auto-hide floating sidebar toggle when inside an active mobile chat thread (Direct or Group)
  useEffect(() => {
    const inActiveThread = Boolean(isMobile && (active || isGroupThread));
    emitSmartChromeOverlay(inActiveThread);
    return () => {
      emitSmartChromeOverlay(false);
    };
  }, [isMobile, active, isGroupThread]);

  // Re-select persisted activeThreadId once contacts finish loading
  useEffect(() => {
    if (loading || active || activeGroupId || contacts.length === 0) return;
    try {
      const saved = localStorage.getItem(ACTIVE_THREAD_KEY) || localStorage.getItem('averia.chat.activeThreadId');
      if (saved && contacts.some((c) => c.userId === saved)) {
        setActive(saved);
      }
    } catch {}
  }, [loading, active, activeGroupId, contacts]);

  const activeRow = active ? rowFor(active) : undefined;
  const guardOn = !!activeRow?.guard;

  const thread = useMemo(() => {
    if (!user) return [];
    const t = threadQuery.trim().toLowerCase();
    if (isGroupThread && activeGroupId) {
      return groupMsgs
        .map((gm): ChatMsg => ({
          id: gm.id,
          sender_id: gm.sender_id,
          receiver_id: activeGroupId,
          content: gm.content ?? '',
          kind: gm.kind ?? 'text',
          media_url: gm.media_url ?? null,
          metadata: gm.metadata ?? {},
          reply_to: gm.reply_to ?? null,
          read: true,
          self_destruct: false,
          viewed_at: null,
          created_at: gm.created_at,
        }))
        .filter((m) => !t || (m.content ?? '').toLowerCase().includes(t));
    }
    if (!active) return [];
    return msgs
      .filter((m) => (m.sender_id === user.id && m.receiver_id === active) || (m.sender_id === active && m.receiver_id === user.id))
      .filter((m) => !t || (m.content ?? '').toLowerCase().includes(t));
  }, [msgs, groupMsgs, active, activeGroupId, isGroupThread, user, threadQuery]);

  // Auto-scroll to latest message: instant on initial open (including image load ResizeObserver), smooth on new messages
  useEffect(() => {
    if (!activeThreadKey || loading) return;
    const isThreadSwitch = prevActiveForScrollRef.current !== activeThreadKey;
    const isNewMessage = thread.length > prevThreadLenRef.current;

    if (isThreadSwitch) {
      prevActiveForScrollRef.current = activeThreadKey;
      prevThreadLenRef.current = thread.length;
      initialOpenUntilRef.current = Date.now() + 600;
      const snapToBottom = () => {
        const el = scrollWrapRef.current;
        if (el) el.scrollTop = el.scrollHeight;
      };
      requestAnimationFrame(snapToBottom);
      const t1 = window.setTimeout(snapToBottom, 60);
      const t2 = window.setTimeout(snapToBottom, 240);
      const t3 = window.setTimeout(snapToBottom, 520);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
        window.clearTimeout(t3);
      };
    }

    if (isNewMessage) {
      prevThreadLenRef.current = thread.length;
      const el = scrollWrapRef.current;
      if (el) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      } else {
        endRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
    } else {
      prevThreadLenRef.current = thread.length;
    }
  }, [thread.length, activeThreadKey, loading]);

  // Keep pinned to bottom when media/images finish loading inside an open thread near bottom
  useEffect(() => {
    const el = scrollWrapRef.current;
    if (!el || !activeThreadKey) return;
    const contentEl = el.firstElementChild;
    if (!contentEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (dist < 180) {
        el.scrollTop = el.scrollHeight;
      }
    });
    ro.observe(contentEl);
    return () => ro.disconnect();
  }, [activeThreadKey]);

  /* mark read */
  useEffect(() => {
    if (!user || !active) return;
    const unread = msgs.filter((m) => m.sender_id === active && m.receiver_id === user.id && !m.read).map((m) => m.id);
    if (!unread.length) return;
    sb.from(table).update({ read: true }).in('id', unread).then(() => {
      setMsgs((p) => p.map((m) => (unread.includes(m.id) ? { ...m, read: true } : m)));
    });
  }, [active, msgs, user, table]);

  /* ---------------- send helpers (optimistic + offline notification) ---------------- */
  const insertMsg = async (payload: Partial<ChatMsg>, to?: string) => {
    if (!user) return;
    if (!to && isGroupThread && activeGroupId) {
      if (isTableUnavailableForSession('group_chat_messages')) {
        toast.error('Apply Phase 2 SQL migration to send group messages.');
        return;
      }
      const tempId = `tmp-${crypto.randomUUID()}`;
      const optimistic = {
        id: tempId,
        thread_id: activeGroupId,
        sender_id: user.id,
        content: payload.content ?? '',
        kind: payload.kind ?? 'text',
        media_url: payload.media_url ?? null,
        metadata: payload.metadata ?? {},
        reply_to: replyTo?.id ?? null,
        created_at: new Date().toISOString(),
      };
      setGroupMsgs((prev) => [...prev, optimistic]);
      setReplyTo(null);

      const { data: sent, error } = await sb
        .from('group_chat_messages')
        .insert({
          thread_id: activeGroupId,
          sender_id: user.id,
          content: optimistic.content,
          kind: optimistic.kind,
          media_url: optimistic.media_url,
          metadata: optimistic.metadata,
          reply_to: optimistic.reply_to,
        })
        .select()
        .single();
      if (error) {
        setGroupMsgs((prev) => prev.filter((m) => m.id !== tempId));
        toast.error(error.message || 'Failed to send group message');
        return;
      }
      if (sent) {
        setGroupMsgs((prev) => prev.map((m) => (m.id === tempId ? sent : m)));
      }
      return;
    }

    const target = to ?? active;
    if (!target) return;
    const secs = rowFor(target)?.disappear_seconds ?? 0;
    const meta = { ...(payload.metadata ?? {}) };
    if (secs > 0) meta.expires_at = new Date(Date.now() + secs * 1000).toISOString();
    const tempId = `tmp-${crypto.randomUUID()}`;
    const optimistic: ChatMsg = {
      id: tempId,
      sender_id: user.id,
      receiver_id: target,
      content: payload.content ?? '',
      kind: payload.kind ?? 'text',
      media_url: payload.media_url ?? null,
      metadata: meta,
      reply_to: to ? null : replyTo?.id ?? null,
      read: false,
      self_destruct: Boolean(payload.self_destruct),
      viewed_at: null,
      created_at: new Date().toISOString(),
    };
    setMsgs((prev) => [...prev, optimistic]);
    if (!to) setReplyTo(null);

    const base: any = {
      sender_id: user.id,
      receiver_id: target,
      content: optimistic.content,
      kind: optimistic.kind,
      media_url: optimistic.media_url,
      reply_to: optimistic.reply_to,
      self_destruct: optimistic.self_destruct,
      metadata: meta,
    };
    if (isJoint) base.workspace_id = scope.workspaceId;

    const { data: inserted, error } = await sb.from(table).insert(base).select().single();
    if (error) {
      setMsgs((prev) => prev.filter((m) => m.id !== tempId));
      toast.error(error.message || 'Message failed to send');
      return;
    }

    if (inserted) {
      setMsgs((prev) => prev.map((m) => (m.id === tempId ? (inserted as ChatMsg) : m)));
      // Broadcast immediately (<100ms delivery to recipient)
      chatBroadcastCh.current?.send({
        type: 'broadcast',
        event: 'new_message',
        payload: inserted,
      });
    }

    // Notify recipient so offline/logged-out users see it immediately on next login
    if (target !== user.id) {
      void pushUserNotification({
        userId: target,
        type: 'message',
        title: `New message`,
        body: (optimistic.content || preview(optimistic)).slice(0, 140),
        actionUrl: '/chat',
      });
    }
  };

  const clearPendingAttachments = useCallback(() => {
    setPendingAttachments((prev) => {
      prev.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      return [];
    });
  }, []);

  const removePendingAttachment = useCallback((id: string) => {
    setPendingAttachments((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  }, []);

  const stageAttachment = (file: File, kind: 'image' | 'video' | 'file' | 'voice', extra: any = {}) => {
    const previewUrl = kind === 'image' || kind === 'video' || kind === 'voice' ? URL.createObjectURL(file) : null;
    setPendingAttachments((prev) => [
      ...prev,
      { id: crypto.randomUUID(), file, kind, previewUrl, extra },
    ]);
  };

  const stageAttachments = (files: File[], fixedKind?: 'image' | 'video' | 'file' | 'voice') => {
    if (!files.length) return;
    const next = files.map((file) => {
      const kind =
        fixedKind ??
        (file.type.startsWith('video') ? 'video' : file.type.startsWith('audio') ? 'voice' : file.type.startsWith('image') ? 'image' : 'file');
      const previewUrl = kind === 'image' || kind === 'video' || kind === 'voice' ? URL.createObjectURL(file) : null;
      return { id: crypto.randomUUID(), file, kind, previewUrl, extra: {} };
    });
    setPendingAttachments((prev) => [...prev, ...next]);
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const loadGroups = useCallback(async () => {
    if (!user || isTableUnavailableForSession('chat_threads')) return;
    try {
      const { data: threadRows, error } = await sb
        .from('chat_threads')
        .select('id, group_name, group_avatar, created_by')
        .eq('is_group', true)
        .order('updated_at', { ascending: false });
      if (error) {
        markTableUnavailableIf404('chat_threads', error);
        return;
      }
      if (!Array.isArray(threadRows) || threadRows.length === 0) {
        setGroups([]);
        return;
      }
      const ids = threadRows.map((t: any) => t.id);
      const { data: memRows } = await sb
        .from('thread_members')
        .select('thread_id, user_id, role')
        .in('thread_id', ids);

      const allMemberIds = Array.from(new Set((memRows ?? []).map((m: any) => m.user_id).filter(Boolean))) as string[];
      let profMap: Record<string, ChatProfile> = {};
      if (allMemberIds.length > 0) {
        const rpc = await sb.rpc('get_public_profiles', { user_ids: allMemberIds });
        if (!rpc.error && Array.isArray(rpc.data)) {
          profMap = Object.fromEntries(rpc.data.map((p: ChatProfile) => [p.user_id, p]));
        }
      }

      setGroups(
        threadRows.map((t: any) => ({
          id: t.id,
          group_name: t.group_name || 'Group Chat',
          group_avatar: t.group_avatar ?? null,
          created_by: t.created_by ?? null,
          members: (memRows ?? [])
            .filter((m: any) => m.thread_id === t.id)
            .map((m: any) => ({
              user_id: m.user_id,
              role: m.role === 'admin' ? 'admin' : 'member',
              profile: profMap[m.user_id],
            })),
        }))
      );
    } catch {}
  }, [user]);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  // Load messages for selected group thread
  useEffect(() => {
    if (!activeGroupId || isTableUnavailableForSession('group_chat_messages')) {
      setGroupMsgs([]);
      return;
    }
    let alive = true;
    (async () => {
      const { data, error } = await sb
        .from('group_chat_messages')
        .select('*')
        .eq('thread_id', activeGroupId)
        .order('created_at', { ascending: true });
      if (error) {
        markTableUnavailableIf404('group_chat_messages', error);
        return;
      }
      if (alive) setGroupMsgs(data ?? []);
    })();

    const ch = supabase
      .channel(`group-msgs-${activeGroupId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'group_chat_messages', filter: `thread_id=eq.${activeGroupId}` },
        (payload: any) => {
          const row = payload.new;
          if (!row?.id) return;
          setGroupMsgs((prev) => (prev.some((m) => m.id === row.id) ? prev : [...prev, row]));
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'group_chat_messages', filter: `thread_id=eq.${activeGroupId}` },
        (payload: any) => {
          const row = payload.new;
          if (!row?.id) return;
          setGroupMsgs((prev) => prev.map((m) => (m.id === row.id ? row : m)));
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'group_chat_messages', filter: `thread_id=eq.${activeGroupId}` },
        (payload: any) => {
          const row = payload.old;
          if (!row?.id) return;
          setGroupMsgs((prev) => prev.filter((m) => m.id !== row.id));
        }
      )
      .subscribe();

    return () => {
      alive = false;
      supabase.removeChannel(ch);
    };
  }, [activeGroupId]);

  const handleCreateGroup = async ({ name, avatarUrl, members }: GroupCreatePayload) => {
    if (!user) return;
    if (isTableUnavailableForSession('chat_threads')) {
      toast.error('Run the Phase 2 SQL migration to enable group chats.');
      return;
    }
    const { data: thread, error } = await sb
      .from('chat_threads')
      .insert({
        is_group: true,
        group_name: name,
        group_avatar: avatarUrl,
        created_by: user.id,
      })
      .select()
      .single();
    if (error || !thread) {
      if (error) markTableUnavailableIf404('chat_threads', error);
      toast.error(error?.message || 'Could not create group (apply Phase 2 SQL migration first)');
      return;
    }
    const rowsToInsert = [
      { thread_id: thread.id, user_id: user.id, role: 'admin' },
      ...members.map((m) => ({ thread_id: thread.id, user_id: m.user_id, role: 'member' })),
    ];
    await sb.from('thread_members').insert(rowsToInsert);
    await loadGroups();
    setActive(null);
    setActiveGroupId(thread.id);
    toast.success(`Group "${name}" created`);
  };

  const handleRenameGroup = async (groupId: string, newName: string) => {
    await sb.from('chat_threads').update({ group_name: newName, updated_at: new Date().toISOString() }).eq('id', groupId);
    setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, group_name: newName } : g)));
  };

  const handleAddGroupMember = async (groupId: string, profile: ChatProfile) => {
    await sb.from('thread_members').insert({ thread_id: groupId, user_id: profile.user_id, role: 'member' });
    setGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? { ...g, members: [...g.members, { user_id: profile.user_id, role: 'member', profile }] }
          : g
      )
    );
  };

  const handleRemoveGroupMember = async (groupId: string, memberUserId: string) => {
    await sb.from('thread_members').delete().eq('thread_id', groupId).eq('user_id', memberUserId);
    setGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? { ...g, members: g.members.filter((m) => m.user_id !== memberUserId) }
          : g
      )
    );
    toast.success('Member removed');
  };

  const handleLeaveGroup = async (groupId: string) => {
    if (!user) return;
    await sb.from('thread_members').delete().eq('thread_id', groupId).eq('user_id', user.id);
    setGroups((prev) => prev.filter((g) => g.id !== groupId));
    if (activeGroupId === groupId) setActiveGroupId(null);
    toast.success('Left group');
  };

  const send = async () => {
    const caption = text.trim();
    if (!caption && pendingAttachments.length === 0) return;
    setText('');
    setQuickReplies([]);

    if (pendingAttachments.length > 0) {
      const staged = [...pendingAttachments];
      clearPendingAttachments();
      for (let i = 0; i < staged.length; i++) {
        const item = staged[i];
        await upload(item.file, item.kind, item.extra ?? {}, i === 0 ? caption : '');
      }
      return;
    }

    await insertMsg({ content: caption });
  };

  const onType = (v: string) => {
    setText(v);
    typingCh.current?.send({ type: 'broadcast', event: 'typing', payload: { from: user?.id, to: active } });
  };

  const upload = async (file: File, kind: 'image' | 'video' | 'file' | 'voice', extra: any = {}, caption = '') => {
    if (!user) return;
    setUploading(true);
    const toastId = toast.loading(`Uploading ${file.name}…`);
    const path = `${user.id}/${crypto.randomUUID()}-${file.name.replace(/[^\w.\-]/g, '_')}`;
    const { error } = await supabase.storage.from('chat-media').upload(path, file, { contentType: file.type });
    setUploading(false);
    if (error) {
      toast.error(`Upload failed: ${error.message}`, { id: toastId });
      return;
    }
    toast.success('Attachment sent', { id: toastId });
    await insertMsg({
      kind,
      media_url: path,
      content: caption || (kind === 'file' ? file.name : ''),
      metadata: { name: file.name, size: file.size, ...extra },
    });
  };

  const pickMedia = (f: File) =>
    stageAttachment(f, f.type.startsWith('video') ? 'video' : f.type.startsWith('audio') ? 'voice' : 'image');

  const toggleRecord = async () => {
    if (recording) { recorder.current?.stop(); setRecording(false); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunks.current = [];
      mr.ondataavailable = (e) => chunks.current.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks.current, { type: 'audio/webm' });
        stageAttachment(new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' }), 'voice');
      };
      recorder.current = mr; mr.start(); setRecording(true); setPlusOpen(false);
      toast.info('Recording — tap stop to send');
    } catch { toast.error('Microphone access denied'); }
  };

  const shareLocation = () => {
    setPlusOpen(false);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast.error('Location is unavailable on this device');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        await insertMsg({
          kind: 'location',
          content: `Live location: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
          metadata: { lat: latitude, lng: longitude },
        });
      },
      (err) => {
        if (err?.code === 1) {
          toast.error('Location permission is disabled. Enable GPS & Location access in device settings.');
        } else if (err?.code === 2) {
          toast.error('GPS signal unavailable. Please turn on device Location and try again.');
        } else {
          toast.error('Location request timed out. Please try again.');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  };

  /** Screen snapshot with instant Averia analysis (desktop-only). */
  const screenSnapshot = async () => {
    setPlusOpen(false);
    const isMobileUa = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const hasDisplayMedia = typeof navigator !== 'undefined' && Boolean((navigator.mediaDevices as any)?.getDisplayMedia);
    if (isMobile || isMobileUa || !hasDisplayMedia) {
      toast.info('Screen snapshot is desktop-only — use Media on phone');
      return;
    }
    try {
      const stream = await (navigator.mediaDevices as any).getDisplayMedia({ video: true });
      const track = stream.getVideoTracks()[0];
      const video = document.createElement('video');
      video.srcObject = stream;
      await video.play();
      await new Promise((r) => setTimeout(r, 400));
      const c = document.createElement('canvas');
      c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext('2d')!.drawImage(video, 0, 0);
      track.stop();
      const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
      await upload(new File([blob], `snapshot-${Date.now()}.png`, { type: 'image/png' }), 'image', { snapshot: true });
      toast.success('Screen snapshot shared');
    } catch { toast.error('Screen capture cancelled'); }
  };

  const sendVault = async () => {
    if (!vaultCode.trim()) return;
    await insertMsg({ kind: 'vault', content: vaultCode, self_destruct: true });
    setVaultCode(''); setVaultOpen(false);
    toast.success('One-time encrypted snippet sent');
  };

  const burn = async (m: ChatMsg) => {
    setRevealed((r) => ({ ...r, [m.id]: m.content }));
    await sb.from(table).update({ content: '', viewed_at: new Date().toISOString(), kind: 'vault_burned' }).eq('id', m.id);
  };

  /* ---------------- verification ---------------- */
  const verify = async (m: ChatMsg) => {
    setVerifying(m.id);
    try {
      const isMedia = MEDIA_KINDS.includes(m.kind);
      let payload = m.content;
      if (isMedia && m.media_url) {
        const { data } = await supabase.storage.from('chat-media').createSignedUrl(m.media_url, 600);
        payload = `${m.kind.toUpperCase()} attachment shared in chat (${m.metadata?.name ?? 'file'}): ${data?.signedUrl ?? m.media_url}`;
      }
      const { data, error } = await supabase.functions.invoke('verify-fact', {
        body: { content: payload, contentType: isMedia ? m.kind : 'url' },
      });
      if (error) throw error;
      const res: any = (data as any)?.data ?? data;
      const meta = { ...(m.metadata || {}), verify: { verdict: res?.verdict ?? 'Unclear', score: res?.trustScore ?? null, reasoning: res?.reasoning } };
      const targetTable = isGroupThread ? 'group_chat_messages' : table;
      await sb.from(targetTable).update({ metadata: meta }).eq('id', m.id);
      if (isGroupThread) {
        setGroupMsgs((p) => p.map((x) => (x.id === m.id ? { ...x, metadata: meta } : x)));
      } else {
        setMsgs((p) => p.map((x) => (x.id === m.id ? { ...x, metadata: meta } : x)));
      }
    } catch { toast.error('Verification unavailable right now'); }
    setVerifying(null);
  };

  /* ---------------- reactions & AI helpers ---------------- */
  const react = async (m: ChatMsg, emoji: string) => {
    const reactions = { ...(m.metadata?.reactions ?? {}) };
    reactions[emoji] = Array.from(new Set([...(reactions[emoji] ?? []), user!.id]));
    const meta = { ...(m.metadata ?? {}), reactions };
    if (isGroupThread) {
      setGroupMsgs((p) => p.map((x) => (x.id === m.id ? { ...x, metadata: meta } : x)));
      await sb.from('group_chat_messages').update({ metadata: meta }).eq('id', m.id);
    } else {
      setMsgs((p) => p.map((x) => (x.id === m.id ? { ...x, metadata: meta } : x)));
      await sb.from(table).update({ metadata: meta }).eq('id', m.id);
    }
  };

  const rephrase = async (m: ChatMsg) => {
    setAiBusy(true);
    try {
      const out = await askAveria([{ role: 'user', content: `Rephrase this chat message to be clear and professional. Reply with the rewritten message only:\n\n${m.content}` }]);
      setText(out);
      toast.success('Rephrased into your composer');
    } catch (e: any) { toast.error(e.message); }
    setAiBusy(false);
  };

  const suggestReplies = async (cycle = false) => {
    const nextIdx = cycle ? (replySetIdx + 1) % 3 : 0;
    setReplySetIdx(nextIdx);
    const localSets = [
      ['Got it, thanks!', 'On it right now', 'Can we talk soon?'],
      ['Sounds great 👍', 'Let me check that', 'Send details please'],
      ['Perfect!', 'I agree with you', 'Catch up later'],
    ];
    if (!thread.length) {
      setQuickReplies(localSets[nextIdx]);
      return;
    }
    const lastIncoming = [...thread].reverse().find((m) => m.sender_id !== user?.id)?.content?.toLowerCase() || '';
    const smartFallback = /\b(hi|hey|hy|hello|yo)\b/.test(lastIncoming)
      ? [['Hey! How are you?', 'Hi there!', 'Hello! What’s up?'], ['Doing great, you?', 'Good to hear from you', 'Hey! Need anything?'], ['Hi! Free to chat?', 'All good here!', 'Hey 👋']][nextIdx]
      : /\?/.test(lastIncoming)
        ? [['Yes, definitely!', 'Let me check first', 'Not right now'], ['Good question — checking', 'I’ll get back to you', 'Sure thing!'], ['Works for me', 'Can explain in a min', 'Let’s hop on a call']][nextIdx]
        : /\b(call|ring|meet|zoom|talk)\b/.test(lastIncoming)
          ? [['Ready to talk now', 'Call me in 5 min', 'Let’s do video call'], ['Sure, free now!', 'Can we call later?', 'Calling you soon'], ['I’m available 👍', 'Text me details first', 'Let’s schedule it']][nextIdx]
          : localSets[nextIdx];
    setQuickReplies(smartFallback);

    if (!cycle) return;
    setAiBusy(true);
    try {
      const last = thread.slice(-6).map((m) => `${m.sender_id === user!.id ? 'Me' : 'Them'}: ${m.content || preview(m)}`).join('\n');
      const out = await askAveria([{ role: 'user', content: `Suggest 3 very short chat replies (max 5 words each) for this conversation. Reply as a plain list, one per line, no numbering:\n${last}` }]);
      const parsed = out.split('\n').map((s) => s.replace(/^[-*\d.\s]+/, '').trim()).filter(Boolean).slice(0, 3);
      if (parsed.length > 0) setQuickReplies(parsed);
    } catch {
      // Instant smart fallback already applied
    }
    setAiBusy(false);
  };

  // Auto-update Smart Replies continuously when opening a thread or new messages arrive
  useEffect(() => {
    if (!activeThreadKey || !smartRepliesOn) return;
    void suggestReplies(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThreadKey, thread.length, smartRepliesOn]);

  const shareMessagesExternally = async (messagesToShare: ChatMsg[]) => {
    if (!messagesToShare.length) return;
    const textBody = messagesToShare.map((m) => m.content || preview(m)).filter(Boolean).join('\n\n');
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: `Averia Chat — ${activeName}`, text: textBody });
        return;
      }
      await navigator.clipboard.writeText(textBody);
      toast.success('Copied to clipboard (native share unavailable on this browser)');
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        toast.error('Could not share message');
      }
    }
  };

  const handleForwardTo = async (targetUserId: string) => {
    if (!forwardTargets.length) return;
    for (const m of forwardTargets) {
      await insertMsg(
        {
          kind: m.kind,
          content: m.content,
          media_url: m.media_url,
          metadata: { ...(m.metadata || {}), forwarded: true },
        },
        targetUserId,
      );
    }
    toast.success(`Forwarded ${forwardTargets.length > 1 ? `${forwardTargets.length} messages` : 'message'}`);
    setForwardTargets([]);
    setSelectMode(false);
    setSelectedIds([]);
  };

  const formatDatePill = (iso: string) => {
    const d = new Date(iso);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const translateMsg = async (m: ChatMsg) => {
    if (translations[m.id]) return;
    try {
      const out = await askAveria([{ role: 'user', content: `Translate this message into ${navigator.language || 'English'}. Reply with the translation only:\n${m.content}` }]);
      setTranslations((t) => ({ ...t, [m.id]: out }));
    } catch { /* silent */ }
  };

  useEffect(() => {
    if (!translate) return;
    thread.filter((m) => m.sender_id !== user?.id && m.kind === 'text' && m.content && !translations[m.id])
      .slice(-8).forEach(translateMsg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [translate, thread.length]);

  /* ---------------- contact row controls ---------------- */
  const safeUpsertContact = async (record: Record<string, any>) => {
    if (!user?.id) return { error: { message: 'Not authenticated' } };
    const clean = { ...record, owner_id: user.id };
    delete clean.id;
    const up = await sb.from('chat_contacts').upsert(clean, { onConflict: 'owner_id,contact_id,environment_context' });
    if (!up.error) return { error: null };

    // Fallback if unique constraint is missing or schema differs
    const existing = await sb
      .from('chat_contacts')
      .select('id')
      .eq('owner_id', user.id)
      .eq('contact_id', clean.contact_id)
      .eq('environment_context', clean.environment_context)
      .maybeSingle();

    if (existing.data?.id) {
      return sb.from('chat_contacts').update(clean).eq('id', existing.data.id).eq('owner_id', user.id);
    }
    return sb.from('chat_contacts').insert(clean);
  };

  const setRowFlag = async (contactId: string, patch: Partial<ContactRow>) => {
    if (!user) return;
    const existing = rowFor(contactId);
    const next = { owner_id: user.id, contact_id: contactId, environment_context: envTag, ...existing, ...patch };
    const { error } = await safeUpsertContact(next);
    if (error) { toast.error(error.message); return; }
    setRows((p) => {
      const i = p.findIndex((r) => r.contact_id === contactId);
      const merged = { contact_id: contactId, pinned: false, muted: false, archived: false, guard: false, disappear_seconds: 0, ...existing, ...patch } as ContactRow;
      if (i >= 0) { const c = [...p]; c[i] = merged; return c; }
      return [...p, merged];
    });
  };

  const addContact = async (p: ChatProfile) => {
    if (!user) return;
    setProfiles((prev) => ({ ...prev, [p.user_id]: p }));
    setRows((prev) => prev.some((r) => r.contact_id === p.user_id) ? prev
      : [...prev, { contact_id: p.user_id, pinned: false, muted: false, archived: false, guard: false, disappear_seconds: 0 }]);
    setActive(p.user_id);
    const { error } = await safeUpsertContact({
      owner_id: user.id,
      contact_id: p.user_id,
      environment_context: envTag,
    });
    if (error) {
      console.warn('chat_contacts upsert fallback warning:', error.message);
    }
  };

  const removeContact = async (id: string) => {
    if (!user) return;
    await sb.from('chat_contacts').delete().eq('owner_id', user.id).eq('contact_id', id).eq('environment_context', envTag);
    setRows((p) => p.filter((r) => r.contact_id !== id));
    if (active === id) {
      setActive(null);
      try {
        localStorage.removeItem(ACTIVE_THREAD_KEY);
        localStorage.removeItem('averia.chat.activeThreadId');
      } catch {}
    }
    toast.success('Contact removed');
  };

  const clearThread = async () => {
    if (!user || (!active && !isGroupThread)) return;
    const ids = thread.filter((m) => m.sender_id === user.id).map((m) => m.id);
    if (!ids.length) return;
    if (isGroupThread) {
      await sb.from('group_chat_messages').delete().in('id', ids);
      setGroupMsgs((p) => p.filter((m) => !ids.includes(m.id)));
    } else {
      await sb.from(table).delete().in('id', ids);
      setMsgs((p) => p.filter((m) => !ids.includes(m.id)));
    }
    toast.success('Your messages deleted');
  };

  /* ---------------- bookmarks ---------------- */
  const addBookmark = async (m: ChatMsg) => {
    if (!user || !active) return;
    const { data, error } = await sb.from('chat_bookmarks').insert({
      user_id: user.id, peer_id: active, environment_context: envTag,
      message_id: m.id, label: (m.content || preview(m)).slice(0, 60), content: m.content,
    }).select().single();
    if (error) { toast.error(error.message); return; }
    setBookmarks((b) => [...b, data]);
    toast.success('Pinned as sticky note');
  };

  const removeBookmark = async (id: string) => {
    await sb.from('chat_bookmarks').delete().eq('id', id);
    setBookmarks((b) => b.filter((x) => x.id !== id));
  };

  const threadBookmarks = bookmarks.filter((b: any) => b.peer_id === active);

  /* ---------------- export ---------------- */
  const doExport = async (mode: 'json' | 'pdf') => {
    if (mode === 'pdf') {
      const resolvedRows = await Promise.all(
        thread.map(async (m) => {
          let mediaUrl: string | null = null;
          if (m.media_url && ['image', 'video', 'voice', 'file'].includes(m.kind)) {
            try {
              const { data } = await supabase.storage.from('chat-media').createSignedUrl(m.media_url, 3600);
              mediaUrl = data?.signedUrl ?? null;
            } catch {}
          }
          return {
            who: m.sender_id === user!.id ? 'Me' : activeName,
            when: new Date(m.created_at).toLocaleString(),
            body: m.content || preview(m),
            kind: m.kind,
            mediaUrl,
            fileName: m.metadata?.name ?? null,
          };
        }),
      );
      if (!exportPrintablePdf(`Averia thread — ${activeName}`, resolvedRows)) toast.error('Allow pop-ups to export PDF');
      setExportOpen(false);
      return;
    }
    const rowsOut = thread.map((m) => ({
      who: m.sender_id === user!.id ? 'Me' : activeName,
      when: new Date(m.created_at).toLocaleString(),
      body: m.content || preview(m),
    }));
    if (exportPwd.length < 4) { toast.error('Use a password of at least 4 characters'); return; }
    await exportEncryptedJson(`averia-thread-${activeName}`, { peer: activeName, exported: new Date().toISOString(), messages: rowsOut }, exportPwd);
    setExportPwd(''); setExportOpen(false);
    toast.success('Encrypted archive downloaded');
  };

  /* ---------------- mass broadcast ---------------- */
  const sendBroadcast = async () => {
    if (!massText.trim() || !massSel.length) return;
    for (const id of massSel) await insertMsg({ content: massText.trim(), metadata: { broadcast: true } }, id);
    if (user && !isTableUnavailableForSession('notifications')) {
      const { error: nErr } = await sb.from('notifications').insert(massSel.map((id) => ({
        user_id: id, type: 'message', title: 'Verified broadcast', body: massText.trim().slice(0, 160), action_url: '/chat',
      })));
      if (nErr) markTableUnavailableIf404('notifications', nErr);
    }
    toast.success(`Broadcast sent to ${massSel.length} contacts`);
    setMassText(''); setMassSel([]); setMassOpen(false);
  };

  const openPinPicker = async () => {
    setPlusOpen(false);
    const { data } = isJoint
      ? await sb.from('shared_vault_items').select('id,title,content,kind').eq('workspace_id', scope.workspaceId).order('created_at', { ascending: false }).limit(20)
      : isTableUnavailableForSession('vault_items')
        ? { data: [] }
        : await (async () => {
            const res = await sb.from('vault_items').select('*').eq('user_id', user?.id).order('created_at', { ascending: false }).limit(20);
            if (res.error) {
              markTableUnavailableIf404('vault_items', res.error);
              return { data: [] };
            }
            return res;
          })();
    setPinItems(data ?? []);
    setPinPickerOpen(true);
  };

  const pinItem = async (it: any) => {
    setPinPickerOpen(false);
    await insertMsg({ kind: 'pin', content: it.title || 'Workspace item', metadata: { note: (it.content ?? '').slice(0, 240), itemId: it.id } });
  };

  const activeProfile: ChatProfile | null = active
    ? profiles[active] ?? {
        user_id: active,
        display_name: 'Averia User',
        full_name: 'Averia User',
        avatar_url: null,
        averia_id: `AV-${active.slice(0, 8).toUpperCase()}`,
      }
    : null;
  const activeName = isGroupThread
    ? (activeGroup?.group_name || 'Group Chat')
    : (activeProfile?.display_name || activeProfile?.full_name || 'Averia User');
  const sharedVisual = thread.filter((m) => ['image', 'video'].includes(m.kind));
  const sharedVoice = thread.filter((m) => m.kind === 'voice');
  const sharedFiles = thread.filter((m) => m.kind === 'file');

  if (!user) return null;

  const setReminderFromMessage = async (m: ChatMsg) => {
    if (!user) return;
    const due = detectDate(m.content || '') || new Date(Date.now() + 60 * 60 * 1000);
    await pushUserNotification({
      userId: user.id,
      type: 'reminder',
      title: `Reminder: ${activeName}`,
      body: (m.content || preview(m)).slice(0, 140),
      actionUrl: '/chat',
      metadata: { due_at: due.toISOString(), message_id: m.id },
    });
    void logUserActivity({
      userId: user.id,
      category: 'chat',
      action: 'reminder_created',
      summary: `Set reminder for ${due.toLocaleString()}`,
    });
    toast.success(`Reminder saved for ${due.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
  };

  const handleSelectFilter = (k: 'all' | 'unread' | 'calls' | 'requests' | 'vault' | 'pinned' | 'work' | 'personal') => {
    if (k === 'vault' && !vaultUnlocked) {
      setVaultPinInput('');
      setVaultPinOpen(true);
      return;
    }
    setFilter(k);
  };

  const submitVaultPin = () => {
    const saved = localStorage.getItem('averia.vault.pin') || '1234';
    if (vaultPinInput.trim().length < 4) {
      toast.error('Enter a 4+ digit Vault PIN');
      return;
    }
    if (!localStorage.getItem('averia.vault.pin')) {
      localStorage.setItem('averia.vault.pin', vaultPinInput.trim());
      toast.success('Vault PIN created & unlocked');
    } else if (vaultPinInput.trim() !== saved) {
      toast.error('Incorrect Vault PIN');
      return;
    } else {
      toast.success('Hidden Vault unlocked');
    }
    setVaultUnlocked(true);
    setVaultPinOpen(false);
    setFilter('vault');
  };

  const disappearLabel = (s?: number) => {
    if (!s) return 'Off';
    if (s >= 86400) return `${Math.round(s / 86400)}d`;
    if (s >= 3600) return `${Math.round(s / 3600)}h`;
    if (s >= 60) return `${Math.round(s / 60)}m`;
    return `${s}s`;
  };

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-background pt-[env(safe-area-inset-top)]">
      <div className="container mx-auto px-3 sm:px-4 flex-1 min-h-0 flex">
        {/* ============ CHAT LIST ============ */}
        <aside className={`w-full md:w-[310px] xl:w-[340px] shrink-0 border-r border-white/[0.06] flex flex-col min-h-0 ${active || activeGroupId ? 'hidden md:flex' : 'flex'}`}>
          <div className="w-full px-3 pt-0 pb-2.5 border-b border-white/[0.06] space-y-2.5 bg-background/95 backdrop-blur-xl">
            <div className="h-14 pl-11 md:pl-0 flex items-center justify-between gap-2">
              <h1 className="font-heading text-base md:text-lg font-semibold tracking-tight whitespace-nowrap flex items-center gap-2">
                Messages
                {isJoint && <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-white/10 text-foreground">JOINT</span>}
              </h1>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  size="icon"
                  variant="ghost"
                  data-compact-pill
                  className={`h-8 w-8 rounded-full ${panicBlur ? 'text-amber-300 bg-amber-400/15' : ''}`}
                  title={panicBlur ? 'Disable Panic Blur (Ctrl+Shift+B)' : 'Enable Panic Blur (Ctrl+Shift+B)'}
                  onClick={() => setPanicBlur((v) => !v)}
                >
                  {panicBlur ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
                <Button size="icon" variant="ghost" data-compact-pill className="h-8 w-8 rounded-full" title="Verified broadcast" onClick={() => setMassOpen(true)}>
                  <Megaphone className="h-4 w-4" />
                </Button>
                <button
                  type="button"
                  data-compact-pill
                  data-active="true"
                  onClick={() => setNewChat(true)}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-full text-xs !bg-white !text-black font-semibold shadow-sm hover:opacity-95 active:scale-95 transition"
                >
                  <Plus className="h-3.5 w-3.5" /> New
                </button>
              </div>
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input value={listQuery} onChange={(e) => setListQuery(e.target.value)}
                placeholder="Search threads or Averia ID..." className="pl-8 h-9 text-xs rounded-xl bg-white/[0.05] border-white/[0.08]" />
            </div>
            <div className="flex w-full gap-1.5 overflow-x-auto scrollbar-hide pr-2 pb-0.5">
              {([['all', 'All'], ['unread', 'Unread'], ['calls', 'Calls'], ['requests', 'Requests'], ['pinned', 'Pinned'], ['vault', 'Vault'], ['work', 'Work'], ['personal', 'Personal']] as const).map(([k, label]) => {
                const activeFilter = filter === k;
                return (
                  <button
                    key={k}
                    type="button"
                    data-compact-pill
                    data-active={activeFilter ? 'true' : undefined}
                    aria-pressed={activeFilter}
                    onClick={() => handleSelectFilter(k)}
                    className={`h-7 px-3 rounded-full text-[11px] whitespace-nowrap shrink-0 transition active:scale-95 flex items-center gap-1 ${
                      activeFilter
                        ? '!bg-white !text-black font-semibold shadow-sm'
                        : 'bg-white/[0.05] text-zinc-400 hover:bg-white/[0.1] hover:text-white'
                    }`}
                  >
                    {k === 'vault' && <Lock className="h-2.5 w-2.5 shrink-0" />}
                    {k === 'calls' && <Phone className="h-2.5 w-2.5 shrink-0" />}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Broadcast hub */}
          {broadcasts.length > 0 && (
            <div className="px-3 py-2 border-b border-cyan-300/20 bg-cyan-400/5">
              <p className="text-[9px] uppercase tracking-wider text-cyan-300/80 flex items-center gap-1 mb-1">
                <Radio className="h-3 w-3" /> Broadcast hub
              </p>
              <p className="text-[11px] font-medium truncate">{broadcasts[0].title}</p>
              <p className="text-[10px] text-muted-foreground truncate">{broadcasts[0].body}</p>
            </div>
          )}

          <ScrollArea className="flex-1 min-h-0 thin-scroll">
            {filter === 'calls' ? (
              <CallHistoryList
                userId={user.id}
                knownProfiles={profiles}
                groups={groups.map((g) => ({
                  id: g.id,
                  group_name: g.group_name,
                  members: g.members.map((m) => ({
                    user_id: m.user_id,
                    profile: m.profile
                      ? {
                          display_name: m.profile.display_name,
                          full_name: m.profile.full_name,
                          avatar_url: m.profile.avatar_url,
                          averia_id: m.profile.averia_id,
                        }
                      : null,
                  })),
                }))}
                onStartCall={startCall}
                onStartGroupCall={startGroupCall}
                searchQuery={listQuery}
              />
            ) : loading ? (
              <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
            ) : contacts.length === 0 && groups.length === 0 ? (
              <div className="text-center py-14 px-6">
                <MessageSquarePlus className="h-10 w-10 mx-auto mb-3 text-primary/50" />
                <p className="text-xs text-muted-foreground">No threads here. Attach a contact via their Averia ID.</p>
                <Button size="sm" variant="outline" className="mt-3 h-7 text-[11px]" onClick={() => setNewChat(true)}>+ New Chat</Button>
              </div>
            ) : (
              <>
                {groups.length > 0 && filter === 'all' && groups.map((g) => (
                  <div
                    key={g.id}
                    onClick={() => { setActive(null); setActiveGroupId(g.id); }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 border-b border-white/[0.04] text-left cursor-pointer transition-colors ${
                      activeGroupId === g.id ? 'bg-white/[0.1] border-l-2 border-l-white' : 'hover:bg-white/[0.05]'
                    }`}
                  >
                    <UserAvatar url={g.group_avatar} name={g.group_name} size="sm" />
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium truncate flex items-center gap-1.5">
                        <Users className="h-3 w-3 text-primary shrink-0" />
                        {g.group_name}
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {g.members.length} members
                      </p>
                    </div>
                  </div>
                ))}
                {contacts.map((c) => (
              <ContextMenu key={c.userId}>
                <ContextMenuTrigger asChild>
                  <div
                    onClick={() => {
                      setActiveGroupId(null);
                      setActive(c.userId);
                      try { localStorage.setItem(ACTIVE_THREAD_KEY, c.userId); } catch {}
                    }}
                    className={`group w-full flex items-center gap-2.5 px-3 py-2.5 border-b border-white/[0.04] text-left cursor-pointer transition-colors ${
                      active === c.userId ? 'bg-white/[0.1] border-l-2 border-l-white' : 'hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <span className={online.includes(c.userId) ? 'block rounded-full ring-2 ring-cyan-400/80 shadow-[0_0_12px_-1px_rgba(34,211,238,0.9)] animate-pulse' : 'block'}>
                        <UserAvatar url={c.avatar} name={c.name} size="sm" />
                      </span>
                    </div>
                    <div className={`flex-1 min-w-0 transition ${panicBlur ? 'blur-sm hover:blur-none' : ''}`}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[13px] font-medium truncate flex items-center gap-1">
                          {c.row?.pinned && <Pin className="h-2.5 w-2.5 text-cyan-300" />}
                          {c.row?.muted && <BellOff className="h-2.5 w-2.5 text-muted-foreground" />}
                          {c.name}
                        </p>
                        <span className="text-[10px] text-muted-foreground shrink-0">{fmt(c.lastAt)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] text-muted-foreground truncate">{c.last}</p>
                        {c.unread > 0 && (
                          <span className="shrink-0 min-w-[16px] h-4 px-1 rounded-full bg-cyan-400 text-[10px] font-bold text-slate-900 flex items-center justify-center">{c.unread}</span>
                        )}
                      </div>
                    </div>
                    <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                      <button title="Pin" onClick={(e) => { e.stopPropagation(); setRowFlag(c.userId, { pinned: !c.row?.pinned }); }} className="h-6 w-6 grid place-items-center rounded hover:bg-secondary"><Pin className="h-3 w-3" /></button>
                      <button title="Mute" onClick={(e) => { e.stopPropagation(); setRowFlag(c.userId, { muted: !c.row?.muted }); }} className="h-6 w-6 grid place-items-center rounded hover:bg-secondary"><BellOff className="h-3 w-3" /></button>
                      <button title="Archive" onClick={(e) => { e.stopPropagation(); setRowFlag(c.userId, { archived: !c.row?.archived }); }} className="h-6 w-6 grid place-items-center rounded hover:bg-secondary"><Archive className="h-3 w-3" /></button>
                    </div>
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent className="z-[130] w-52">
                  <ContextMenuItem onClick={() => setRowFlag(c.userId, { pinned: !c.row?.pinned })}>{c.row?.pinned ? 'Unpin' : 'Pin'} conversation</ContextMenuItem>
                  <ContextMenuItem onClick={() => setRowFlag(c.userId, { muted: !c.row?.muted })}>{c.row?.muted ? 'Unmute' : 'Mute'}</ContextMenuItem>
                  <ContextMenuItem onClick={() => setRowFlag(c.userId, { archived: !c.row?.archived })}>{c.row?.archived ? 'Unarchive' : 'Archive'}</ContextMenuItem>
                  <ContextMenuItem onClick={() => setRowFlag(c.userId, { guard: !c.row?.guard })}>
                    {c.row?.guard ? 'Disable' : 'Enable'} security guard
                  </ContextMenuItem>
                  <ContextMenuItem className="text-destructive" onClick={() => removeContact(c.userId)}>Remove contact</ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            ))}
              </>
            )}
          </ScrollArea>
        </aside>

        {/* ============ THREAD ============ */}
        <AnimatePresence mode="wait">
          <motion.section
            key={active ?? activeGroupId ?? 'empty'}
            initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className={`flex-1 min-w-0 flex flex-col min-h-0 ${active || activeGroupId ? 'flex' : 'hidden md:flex'}`}
          >
            {!(isGroupThread || (active && activeProfile)) ? (
              <div className="flex-1 flex items-center justify-center text-center px-6">
                <div className="glass-card rounded-2xl p-8 max-w-sm border border-white/[0.07]">
                  <Users className="h-10 w-10 mx-auto mb-3 text-foreground/70" />
                  <p className="font-heading font-semibold text-base mb-1">Encrypted Workspace</p>
                  <p className="text-xs text-muted-foreground mb-4">Select a conversation on the left or start a new encrypted thread using an Averia ID.</p>
                  <button
                    type="button"
                    data-compact-pill
                    data-active="true"
                    onClick={() => setNewChat(true)}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full text-xs !bg-white !text-black font-semibold shadow-sm hover:opacity-95 active:scale-95 transition"
                  >
                    <Plus className="h-3.5 w-3.5" /> Start New Chat
                  </button>
                </div>
              </div>
            ) : (
              <>
                {isGroupThread && activeGroup ? (
                  <header className="h-14 shrink-0 px-3 sm:px-4 border-b border-white/[0.06] flex flex-row items-center gap-2 bg-background/95 backdrop-blur-xl shadow-none">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="md:hidden h-8 w-8 shrink-0"
                      onClick={() => setActiveGroupId(null)}
                      aria-label="Back to chats"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </Button>
                    <button
                      type="button"
                      data-no-dark
                      data-no-global-motion
                      onClick={() => setGroupInfoOpen(true)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left bg-transparent border-0 shadow-none p-0 hover:opacity-90 transition"
                      title="Open group info"
                    >
                      <div className="shrink-0">
                        <UserAvatar url={activeGroup.group_avatar} name={activeGroup.group_name} size="sm" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold truncate">{activeGroup.group_name}</p>
                        <p className="text-[10px] text-muted-foreground truncate">
                          {activeGroup.members.length} members · Tap for info
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 rounded-full text-emerald-400 hover:bg-emerald-500/15"
                        title="Group Voice Call"
                        onClick={() => {
                          const peers = activeGroup.members
                            .filter((m) => m.user_id !== user.id)
                            .map((m) => ({
                              userId: m.user_id,
                              name: m.profile?.display_name || m.profile?.full_name || 'Member',
                              avatar: m.profile?.avatar_url ?? null,
                              averiaId: m.profile?.averia_id ?? null,
                            }));
                          void startGroupCall(peers, 'audio', activeGroup.id, activeGroup.group_name);
                        }}
                      >
                        <Phone className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 rounded-full text-cyan-300 hover:bg-cyan-500/15"
                        title="Group Video Call"
                        onClick={() => {
                          const peers = activeGroup.members
                            .filter((m) => m.user_id !== user.id)
                            .map((m) => ({
                              userId: m.user_id,
                              name: m.profile?.display_name || m.profile?.full_name || 'Member',
                              avatar: m.profile?.avatar_url ?? null,
                              averiaId: m.profile?.averia_id ?? null,
                            }));
                          void startGroupCall(peers, 'video', activeGroup.id, activeGroup.group_name);
                        }}
                      >
                        <Video className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="hidden sm:inline-flex h-8 w-8 shrink-0"
                        onClick={() => setShowThreadSearch((v) => !v)}
                        title="Search in chat"
                      >
                        <Search className="h-4 w-4" />
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" title="Group options">
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="z-[130] w-56">
                          <DropdownMenuItem onClick={() => setGroupInfoOpen(true)}>
                            <Info className="h-3.5 w-3.5 mr-2" /> Group info
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setShowThreadSearch((v) => !v)}>
                            <Search className="h-3.5 w-3.5 mr-2" /> Search
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => { setSelectMode((v) => !v); setSelectedIds([]); }}>
                            <CheckSquare className="h-3.5 w-3.5 mr-2" /> {selectMode ? 'Cancel selection' : 'Select messages'}
                          </DropdownMenuItem>
                          {selectedIds.length > 0 && (
                            <>
                              <DropdownMenuItem onClick={() => {
                                const sel = thread.filter((m) => selectedIds.includes(m.id));
                                setForwardTargets(sel);
                                setForwardOpen(true);
                              }}>
                                <Forward className="h-3.5 w-3.5 mr-2" /> Forward ({selectedIds.length})
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => {
                                const sel = thread.filter((m) => selectedIds.includes(m.id));
                                void shareMessagesExternally(sel);
                              }}>
                                <Share2 className="h-3.5 w-3.5 mr-2" /> Share ({selectedIds.length})
                              </DropdownMenuItem>
                            </>
                          )}
                          <DropdownMenuSeparator />
                          <div className="flex items-center justify-between px-2 py-1.5">
                            <span className="text-[12px] flex items-center gap-1.5"><BellOff className="h-3.5 w-3.5 text-muted-foreground" /> Mute notifications</span>
                            <Switch
                              checked={Boolean(activeGroup && (groupPrefs[activeGroup.id]?.muted ?? localStorage.getItem(`averia.group.muted.${activeGroup.id}`) === 'true'))}
                              onCheckedChange={(v) => {
                                if (!activeGroup) return;
                                setGroupPrefs((prev) => ({ ...prev, [activeGroup.id]: { ...prev[activeGroup.id], muted: v } }));
                                try { localStorage.setItem(`averia.group.muted.${activeGroup.id}`, String(v)); } catch {}
                                toast.success(v ? 'Group muted' : 'Group unmuted');
                              }}
                            />
                          </div>
                          <DropdownMenuItem onClick={() => setMediaOpen(true)}>
                            <Paperclip className="h-3.5 w-3.5 mr-2" /> Shared media
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setExportOpen(true)}>
                            <FileDown className="h-3.5 w-3.5 mr-2" /> Export chat
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <div className="flex items-center justify-between px-2 py-1.5">
                            <span className="text-[12px] flex items-center gap-1.5"><ShieldAlert className="h-3.5 w-3.5 text-cyan-300" /> Security</span>
                            <Switch
                              checked={Boolean(activeGroup && (groupPrefs[activeGroup.id]?.guard ?? localStorage.getItem(`averia.group.guard.${activeGroup.id}`) === 'true'))}
                              onCheckedChange={(v) => {
                                if (!activeGroup) return;
                                setGroupPrefs((prev) => ({ ...prev, [activeGroup.id]: { ...prev[activeGroup.id], guard: v } }));
                                try { localStorage.setItem(`averia.group.guard.${activeGroup.id}`, String(v)); } catch {}
                                toast.success(v ? 'Security guard enabled' : 'Security guard disabled');
                              }}
                            />
                          </div>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={clearThread}>
                            <Trash2 className="h-3.5 w-3.5 mr-2" /> Clear chat
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => void handleLeaveGroup(activeGroup.id)} className="text-destructive">
                            <UserX className="h-3.5 w-3.5 mr-2" /> Leave group
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </header>
                ) : active && activeProfile ? (
                  <header className="h-14 shrink-0 px-3 sm:px-4 border-b border-white/[0.06] flex flex-row items-center gap-2 bg-background/95 backdrop-blur-xl shadow-none">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="md:hidden h-8 w-8 shrink-0"
                      onClick={() => {
                        setActive(null);
                        try {
                          localStorage.removeItem(ACTIVE_THREAD_KEY);
                          localStorage.removeItem('averia.chat.activeThreadId');
                        } catch {}
                      }}
                      aria-label="Back to chats"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </Button>
                    <button
                      type="button"
                      data-no-dark
                      data-no-global-motion
                      onClick={() => setContactInfoOpen(true)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left bg-transparent border-0 shadow-none p-0 hover:opacity-90 transition"
                      title="Open contact info"
                    >
                      <div className="relative shrink-0">
                        <span className={online.includes(active) ? 'block rounded-full ring-2 ring-cyan-400/80 shadow-[0_0_12px_-1px_rgba(34,211,238,0.9)]' : 'block'}>
                          <UserAvatar url={activeProfile.avatar_url} name={activeName} size="sm" />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-[13px] font-semibold truncate">{activeName}</p>
                          <span className="hidden sm:inline-block text-[9px] font-mono px-1 py-0.5 rounded bg-primary/15 text-primary border border-primary/25 shrink-0">{activeProfile.averia_id}</span>
                        </div>
                        <p className="text-[10px] text-muted-foreground truncate">
                          {typingFrom === active ? 'typing…' : online.includes(active) ? 'Online' : 'Offline'}
                          <span className="sm:hidden font-mono text-primary/90"> · {activeProfile.averia_id}</span>
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 rounded-full text-emerald-400 hover:bg-emerald-500/15"
                        onClick={() => {
                          const tid = [user.id, active].sort().join(':');
                          void startCall({ userId: active, name: activeName, avatar: activeProfile.avatar_url, averiaId: activeProfile.averia_id }, 'audio', tid);
                        }}
                        title="Start WebRTC Audio Call"
                      >
                        <Phone className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 rounded-full text-cyan-300 hover:bg-cyan-500/15"
                        onClick={() => {
                          const tid = [user.id, active].sort().join(':');
                          void startCall({ userId: active, name: activeName, avatar: activeProfile.avatar_url, averiaId: activeProfile.averia_id }, 'video', tid);
                        }}
                        title="Start WebRTC Video Call"
                      >
                        <Video className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon" className="hidden sm:inline-flex h-8 w-8 shrink-0" onClick={() => setShowThreadSearch((v) => !v)} title="Search in chat">
                        <Search className="h-4 w-4" />
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0"><MoreVertical className="h-4 w-4" /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="z-[130] w-56">
                          <DropdownMenuItem onClick={() => setContactInfoOpen(true)}>
                            <Info className="h-3.5 w-3.5 mr-2" /> Contact info
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setShowThreadSearch((v) => !v)}>
                            <Search className="h-3.5 w-3.5 mr-2" /> Search
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => { setSelectMode((v) => !v); setSelectedIds([]); }}>
                            <CheckSquare className="h-3.5 w-3.5 mr-2" /> {selectMode ? 'Cancel selection' : 'Select messages'}
                          </DropdownMenuItem>
                          {selectedIds.length > 0 && (
                            <>
                              <DropdownMenuItem onClick={() => {
                                const sel = thread.filter((m) => selectedIds.includes(m.id));
                                setForwardTargets(sel);
                                setForwardOpen(true);
                              }}>
                                <Forward className="h-3.5 w-3.5 mr-2" /> Forward ({selectedIds.length})
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => {
                                const sel = thread.filter((m) => selectedIds.includes(m.id));
                                void shareMessagesExternally(sel);
                              }}>
                                <Share2 className="h-3.5 w-3.5 mr-2" /> Share ({selectedIds.length})
                              </DropdownMenuItem>
                            </>
                          )}
                          <DropdownMenuSeparator />
                          <div className="flex items-center justify-between px-2 py-1.5">
                            <span className="text-[12px] flex items-center gap-1.5"><BellOff className="h-3.5 w-3.5 text-muted-foreground" /> Mute notifications</span>
                            <Switch checked={Boolean(activeRow?.muted)} onCheckedChange={(v) => setRowFlag(active, { muted: v })} />
                          </div>
                          <DropdownMenuItem onClick={() => setMediaOpen(true)}>
                            <Paperclip className="h-3.5 w-3.5 mr-2" /> Shared media
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setExportOpen(true)}>
                            <FileDown className="h-3.5 w-3.5 mr-2" /> Export chat
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <div className="flex items-center justify-between px-2 py-1.5">
                            <span className="text-[12px] flex items-center gap-1.5"><ShieldAlert className="h-3.5 w-3.5 text-cyan-300" /> Security</span>
                            <Switch checked={guardOn} onCheckedChange={(v) => setRowFlag(active, { guard: v })} />
                          </div>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={clearThread}>
                            <Trash2 className="h-3.5 w-3.5 mr-2" /> Clear chat
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => removeContact(active)} className="text-destructive">
                            <UserX className="h-3.5 w-3.5 mr-2" /> Remove contact
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </header>
                ) : null}

                {/* Sticky bookmark sub-header */}
                {threadBookmarks.length > 0 && (
                  <div className="shrink-0 border-b border-cyan-300/20 bg-cyan-400/5 px-3 py-1.5">
                    <button onClick={() => setShowBookmarks((v) => !v)} className="text-[9px] uppercase tracking-wider text-cyan-300/80 flex items-center gap-1">
                      <Bookmark className="h-3 w-3" /> Sticky notes ({threadBookmarks.length})
                    </button>
                    {showBookmarks && (
                      <div className="flex gap-1.5 mt-1.5 overflow-x-auto no-scrollbar">
                        {threadBookmarks.map((b) => (
                          <span key={b.id} className="shrink-0 max-w-[200px] flex items-center gap-1 px-2 py-1 rounded-lg border border-cyan-300/30 bg-background/50 text-[10px]">
                            <span className="truncate">{b.label}</span>
                            <button onClick={() => removeBookmark(b.id)}><X className="h-2.5 w-2.5" /></button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {showThreadSearch && (
                  <div className="px-3 py-2 border-b border-border/40">
                    <Input value={threadQuery} onChange={(e) => setThreadQuery(e.target.value)} placeholder="Search in this thread…" className="h-8 text-xs bg-secondary/40" />
                  </div>
                )}

                {/* messages */}
                <div className="relative flex-1 min-h-0 flex flex-col">
                  <div
                    ref={scrollWrapRef}
                    onLoadCapture={() => {
                      const el = scrollWrapRef.current;
                      if (!el) return;
                      if (Date.now() <= initialOpenUntilRef.current || el.scrollHeight - el.scrollTop - el.clientHeight < 180) {
                        el.scrollTop = el.scrollHeight;
                      }
                    }}
                    onScroll={(e) => {
                      const el = e.currentTarget;
                      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                      const scrolledUp = distFromBottom > 120;
                      setShowScrollDown(scrolledUp);
                      if (!scrolledUp) setScrolledUnread(0);
                    }}
                    className="flex-1 min-h-0 overflow-y-auto thin-scroll px-3 py-3 space-y-2"
                  >
                    {thread.map((m, idx) => {
                      const mine = m.sender_id === user.id;
                      const parent = m.reply_to ? thread.find((x) => x.id === m.reply_to) : null;
                      const groupSender = isGroupThread && !mine && activeGroup
                        ? activeGroup.members.find((gm) => gm.user_id === m.sender_id)
                        : null;
                      const groupSenderName = groupSender?.profile?.display_name || groupSender?.profile?.full_name || 'Member';
                      const v = m.metadata?.verify;
                      const blockedLink = guardOn && !mine && URL_RE.test(m.content ?? '');
                      const due = !mine && m.kind === 'text' ? detectDate(m.content ?? '') : null;
                      const reactions: Record<string, string[]> = m.metadata?.reactions ?? {};
                      const dateLabel = formatDatePill(m.created_at);
                      const prevDateLabel = idx > 0 ? formatDatePill(thread[idx - 1].created_at) : null;
                      const showDatePill = dateLabel !== prevDateLabel;
                      const isSelected = selectedIds.includes(m.id);

                      return (
                        <div key={m.id} className="space-y-2">
                          {showDatePill && (
                            <div className="flex justify-center my-2">
                              <span className="px-3 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.07] text-zinc-300 border border-white/10 backdrop-blur">
                                {dateLabel}
                              </span>
                            </div>
                          )}

                          <div
                            onClick={() => {
                              if (selectMode) {
                                setSelectedIds((prev) =>
                                  prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id]
                                );
                                return;
                              }
                              setTappedMsgId((curr) => (curr === m.id ? null : m.id));
                            }}
                            className={`flex flex-col ${mine ? 'items-end' : 'items-start'} ${
                              selectMode ? 'cursor-pointer' : ''
                            } ${isSelected ? 'rounded-xl bg-primary/10 px-1.5 py-1' : ''}`}
                          >
                            {(() => {
                              const isMediaCard = ['image', 'video'].includes(m.kind) && Boolean(m.media_url);
                              const hasInlineText = ['text', 'file'].includes(m.kind) && Boolean(m.content) && !blockedLink;
                              const isMenuOpen = openMenuMsgId === m.id;
                              const showTrigger = !selectMode && (isMenuOpen || tappedMsgId === m.id);
                              const metaTicks = (
                                <span
                                  className={`inline-flex items-center gap-1 select-none text-[10px] leading-none ${
                                    mine ? 'text-zinc-300/80' : 'text-muted-foreground'
                                  }`}
                                >
                                  <span>{fmt(m.created_at)}</span>
                                  {m.metadata?.expires_at && <Clock className="h-2.5 w-2.5" />}
                                  {mine && (m.read ? <CheckCheck className="h-3 w-3 text-cyan-300" /> : <Check className="h-3 w-3" />)}
                                </span>
                              );

                              return (
                                <div
                                  className={`group relative max-w-[82%] sm:max-w-[68%] rounded-xl text-[13px] leading-snug ${
                                    isMediaCard ? 'p-1' : 'px-2.5 py-1.5'
                                  } ${
                                    mine
                                      ? 'bg-[#2a2142] border border-white/[0.06] text-white rounded-br-sm'
                                      : 'bg-[#171923] border border-white/[0.06] text-zinc-100 rounded-bl-sm'
                                  }`}
                                >
                                  {/* Small chevron icon button -> opens compact vertical dropdown popup menu */}
                                  {!selectMode && (
                                    <button
                                      type="button"
                                      data-no-dark
                                      data-no-global-motion
                                      onClick={(ev) => {
                                        ev.stopPropagation();
                                        setOpenMenuMsgId((curr) => (curr === m.id ? null : m.id));
                                      }}
                                      aria-label="Message actions"
                                      className={`absolute top-1 right-1 z-20 h-5 w-5 rounded-full flex items-center justify-center bg-black/45 text-white/85 hover:bg-black/70 hover:text-white transition-opacity ${
                                        showTrigger ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                                      }`}
                                    >
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    </button>
                                  )}

                                  {isMenuOpen && (
                                    <div
                                      ref={msgMenuRef}
                                      onClick={(ev) => ev.stopPropagation()}
                                      className={`absolute top-7 ${mine ? 'right-0' : 'left-0'} z-50 w-48 rounded-xl border border-white/10 bg-[#12141e]/95 backdrop-blur-xl shadow-2xl p-1.5 space-y-1`}
                                    >
                                      <div className="flex items-center justify-between px-1 py-0.5">
                                        {['👍', '❤️', '😂', '😮', '🙏', '😢'].map((emoji) => (
                                          <button
                                            key={emoji}
                                            type="button"
                                            data-no-dark
                                            data-no-global-motion
                                            onClick={() => {
                                              setOpenMenuMsgId(null);
                                              void react(m, emoji);
                                            }}
                                            className="h-7 w-7 rounded-md bg-transparent hover:bg-white/10 flex items-center justify-center text-sm transition"
                                          >
                                            {emoji}
                                          </button>
                                        ))}
                                      </div>
                                      <div className="h-px bg-white/10" />
                                      <div className="flex flex-col">
                                        <button
                                          type="button"
                                          data-no-dark
                                          data-no-global-motion
                                          onClick={() => {
                                            setOpenMenuMsgId(null);
                                            setReplyTo(m);
                                          }}
                                          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs bg-transparent hover:bg-white/[0.07] text-zinc-100 text-left"
                                        >
                                          <Reply className="h-3.5 w-3.5 text-muted-foreground" /> Reply
                                        </button>
                                        {m.content && (
                                          <button
                                            type="button"
                                            data-no-dark
                                            data-no-global-motion
                                            onClick={() => {
                                              setOpenMenuMsgId(null);
                                              void navigator.clipboard.writeText(m.content).then(() => toast.success('Copied'));
                                            }}
                                            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs bg-transparent hover:bg-white/[0.07] text-zinc-100 text-left"
                                          >
                                            <Copy className="h-3.5 w-3.5 text-muted-foreground" /> Copy
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          data-no-dark
                                          data-no-global-motion
                                          onClick={() => {
                                            setOpenMenuMsgId(null);
                                            setForwardTargets([m]);
                                            setForwardOpen(true);
                                          }}
                                          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs bg-transparent hover:bg-white/[0.07] text-zinc-100 text-left"
                                        >
                                          <Forward className="h-3.5 w-3.5 text-muted-foreground" /> Forward
                                        </button>
                                        <button
                                          type="button"
                                          data-no-dark
                                          data-no-global-motion
                                          onClick={() => {
                                            setOpenMenuMsgId(null);
                                            void shareMessagesExternally([m]);
                                          }}
                                          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs bg-transparent hover:bg-white/[0.07] text-zinc-100 text-left"
                                        >
                                          <Share2 className="h-3.5 w-3.5 text-muted-foreground" /> Share
                                        </button>
                                        <button
                                          type="button"
                                          data-no-dark
                                          data-no-global-motion
                                          onClick={() => {
                                            setOpenMenuMsgId(null);
                                            setSelectMode(true);
                                            setSelectedIds([m.id]);
                                          }}
                                          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs bg-transparent hover:bg-white/[0.07] text-zinc-100 text-left"
                                        >
                                          <CheckSquare className="h-3.5 w-3.5 text-muted-foreground" /> Select
                                        </button>
                                        {mine && (
                                          <button
                                            type="button"
                                            data-no-dark
                                            data-no-global-motion
                                            onClick={async () => {
                                              setOpenMenuMsgId(null);
                                              if (isGroupThread) {
                                                await sb.from('group_chat_messages').delete().eq('id', m.id);
                                                setGroupMsgs((p) => p.filter((x) => x.id !== m.id));
                                              } else {
                                                await sb.from(table).delete().eq('id', m.id);
                                                setMsgs((p) => p.filter((x) => x.id !== m.id));
                                              }
                                            }}
                                            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs bg-transparent hover:bg-red-500/15 text-red-400 text-left"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" /> Delete
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  )}

                                  {isGroupThread && !mine && (
                                    <p className={`text-[10px] font-semibold text-primary mb-0.5 ${isMediaCard ? 'px-1.5 pt-0.5' : ''}`}>
                                      {groupSenderName}
                                    </p>
                                  )}

                                  {parent && (
                                    <div className={`mb-1 px-2 py-1 rounded-lg text-[10px] truncate ${mine ? 'bg-black/20' : 'bg-background/60'}`}>
                                      ↪ {preview(parent)}
                                    </div>
                                  )}

                                  {m.kind === 'pin' && (
                                    <div className={`rounded-lg p-2 mb-1 ${mine ? 'bg-black/20' : 'bg-background/60'}`}>
                                      <p className="text-[11px] font-semibold flex items-center gap-1"><Pin className="h-3 w-3" /> {m.content}</p>
                                      {m.metadata?.note && <p className="text-[10px] opacity-80 mt-0.5 whitespace-pre-wrap">{m.metadata.note}</p>}
                                      <button onClick={() => navigate('/dashboard')} className="text-[10px] underline mt-1">Open workspace</button>
                                    </div>
                                  )}

                                  {m.kind === 'deal' && (
                                    <button onClick={() => setEscrowOpen(true)} className={`rounded-lg p-2 mb-1 w-full text-left ${mine ? 'bg-black/20' : 'bg-background/60'}`}>
                                      <p className="text-[11px] font-semibold flex items-center gap-1"><ShieldCheck className="h-3 w-3" /> Escrow: {m.content}</p>
                                      <p className="text-[10px] opacity-80">Open deal locker to review & sign</p>
                                    </button>
                                  )}

                                  {m.kind === 'location' && (
                                    <a href={`https://www.google.com/maps?q=${m.metadata?.lat},${m.metadata?.lng}`} target="_blank" rel="noreferrer"
                                      className={`flex items-center gap-1.5 rounded-lg p-2 ${mine ? 'bg-black/20' : 'bg-background/60'}`}>
                                      <MapPin className="h-3.5 w-3.5" /> <span className="text-[11px]">{m.content}</span>
                                    </a>
                                  )}

                                  {m.kind === 'code' && (
                                    <pre className={`rounded-lg p-2 text-[10px] font-mono whitespace-pre-wrap break-all max-h-56 overflow-auto thin-scroll ${mine ? 'bg-black/25' : 'bg-background/70'}`}>{m.content}</pre>
                                  )}

                                  {(m.kind === 'vault' || m.kind === 'vault_burned') && (
                                    <div className={`rounded-lg p-2 ${mine ? 'bg-black/20' : 'bg-background/60'}`}>
                                      {revealed[m.id] ? (
                                        <pre className="text-[10px] font-mono whitespace-pre-wrap break-all">{revealed[m.id]}</pre>
                                      ) : m.kind === 'vault_burned' || (!mine && m.viewed_at) ? (
                                        <p className="text-[11px] flex items-center gap-1 opacity-80"><Flame className="h-3 w-3" /> Snippet burned after reading</p>
                                      ) : mine ? (
                                        <p className="text-[11px] flex items-center gap-1 opacity-90"><Lock className="h-3 w-3" /> One-time snippet sent</p>
                                      ) : (
                                        <button onClick={() => burn(m)} className="text-[11px] flex items-center gap-1 underline">
                                          <Lock className="h-3 w-3" /> Tap to reveal once
                                        </button>
                                      )}
                                    </div>
                                  )}

                                  {m.media_url && (
                                    <div className={isMediaCard ? '' : 'my-0.5'}>
                                      <ChatMedia path={m.media_url} kind={m.kind} name={m.metadata?.name} onOpen={() => setLightbox(m)} />
                                    </div>
                                  )}

                                  {['text', 'file'].includes(m.kind) && m.content && (
                                    blockedLink ? (
                                      <p className="text-[11px] flex items-center gap-1 text-amber-300">
                                        <ShieldAlert className="h-3 w-3" /> Link blocked by security guard — verify before opening.
                                      </p>
                                    ) : (
                                      <div className={`flow-root whitespace-pre-wrap break-words ${isMediaCard ? 'px-1.5 pt-1 pb-0.5' : ''}`}>
                                        <span>{m.content}</span>
                                        <span className="float-right ml-2 mt-1 translate-y-0.5">{metaTicks}</span>
                                      </div>
                                    )
                                  )}

                                  {translate && translations[m.id] && (
                                    <p className="mt-1 text-[11px] italic opacity-80 border-t border-border/30 pt-1">{translations[m.id]}</p>
                                  )}

                                  {/* Media-only verification shield (Image / Video / Audio — never text) */}
                                  {!mine && ['image', 'video', 'voice'].includes(m.kind) && m.media_url && (
                                    <div className={`mt-1 flex items-center gap-1.5 ${isMediaCard ? 'px-1.5' : ''}`}>
                                      {v ? (
                                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full border ${
                                          /real|authentic/i.test(v.verdict) ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                                            : /fake/i.test(v.verdict) ? 'bg-red-500/15 text-red-300 border-red-500/40'
                                            : 'bg-amber-500/15 text-amber-200 border-amber-500/40'}`}
                                          title={v.reasoning}>
                                          {/real|authentic/i.test(v.verdict) ? 'Real Verified' : /fake/i.test(v.verdict) ? 'Debunked Fake' : v.verdict}
                                          {v.score != null ? ` · ${v.score}` : ''}
                                        </span>
                                      ) : (
                                        <button onClick={() => verify(m)} disabled={verifying === m.id}
                                          className="text-[10px] flex items-center gap-1 text-cyan-300 hover:underline">
                                          {verifying === m.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3" />} Verify
                                        </button>
                                      )}
                                    </div>
                                  )}

                                  {due && (
                                    <button onClick={() => downloadIcs(m.content.slice(0, 60), due)}
                                      className="mt-1 text-[10px] flex items-center gap-1 text-cyan-300 hover:underline">
                                      <CalendarPlus className="h-3 w-3" /> Add reminder · {due.toLocaleString()}
                                    </button>
                                  )}

                                  {!hasInlineText && (
                                    <div className={`flex items-center justify-end mt-0.5 ${isMediaCard ? 'px-1.5 pb-0.5' : ''}`}>
                                      {metaTicks}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}

                          {/* Reactions positioned cleanly BELOW the bubble */}
                          {Object.keys(reactions).length > 0 && (
                            <div className={`flex gap-1 mt-1 ${mine ? 'justify-end' : 'justify-start'}`}>
                              {Object.entries(reactions).map(([e, users]) => (
                                <span key={e} className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#151722] border border-white/15 shadow-sm">
                                  {e} {users.length}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      );
                    })}
                    <div ref={endRef} />
                  </div>

                  {/* Floating Scroll-to-Bottom Arrow Button (↓) */}
                  {showScrollDown && (
                    <button
                      type="button"
                      onClick={() => {
                        endRef.current?.scrollIntoView({ behavior: 'smooth' });
                        setShowScrollDown(false);
                        setScrolledUnread(0);
                      }}
                      aria-label="Scroll to latest message"
                      className="absolute bottom-4 right-4 z-20 h-9 w-9 rounded-full bg-[#181b26]/95 border border-white/20 text-white shadow-xl backdrop-blur flex items-center justify-center hover:bg-white hover:text-black transition"
                    >
                      <ArrowDown className="h-4 w-4" />
                      {scrolledUnread > 0 && (
                        <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-emerald-500 text-[9px] font-bold text-black flex items-center justify-center">
                          {scrolledUnread}
                        </span>
                      )}
                    </button>
                  )}
                </div>

                {/* selection action bar or composer */}
                {selectMode ? (
                  <div className="shrink-0 border-t border-white/[0.06] bg-[#12141e]/95 backdrop-blur-xl px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-medium text-foreground">
                      {selectedIds.length} selected
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1.5 text-xs"
                        disabled={selectedIds.length === 0}
                        onClick={() => {
                          const sel = thread.filter((m) => selectedIds.includes(m.id));
                          setForwardTargets(sel);
                          setForwardOpen(true);
                        }}
                      >
                        <Forward className="h-3.5 w-3.5" /> Forward
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1.5 text-xs"
                        disabled={selectedIds.length === 0}
                        onClick={() => {
                          const sel = thread.filter((m) => selectedIds.includes(m.id));
                          void shareMessagesExternally(sel);
                        }}
                      >
                        <Share2 className="h-3.5 w-3.5" /> Share
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        className="h-8 gap-1.5 text-xs"
                        disabled={selectedIds.length === 0}
                        onClick={async () => {
                          const mineIds = thread
                            .filter((m) => selectedIds.includes(m.id) && m.sender_id === user.id)
                            .map((m) => m.id);
                          if (mineIds.length === 0) {
                            toast.info('Only your own sent messages can be deleted');
                            return;
                          }
                          if (isGroupThread) {
                            await sb.from('group_chat_messages').delete().in('id', mineIds);
                            setGroupMsgs((p) => p.filter((x) => !mineIds.includes(x.id)));
                          } else {
                            await sb.from(table).delete().in('id', mineIds);
                            setMsgs((p) => p.filter((x) => !mineIds.includes(x.id)));
                          }
                          setSelectMode(false);
                          setSelectedIds([]);
                          toast.success(`Deleted ${mineIds.length} message${mineIds.length > 1 ? 's' : ''}`);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 text-xs"
                        onClick={() => {
                          setSelectMode(false);
                          setSelectedIds([]);
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                <div className="shrink-0 border-t border-white/[0.06] bg-card/40 backdrop-blur px-2 py-2">
                  {pendingAttachments.length > 0 && (
                    <div className="flex items-center gap-2 mb-2 overflow-x-auto thin-scroll pb-1">
                      {pendingAttachments.map((item) => (
                        <div
                          key={item.id}
                          className="relative shrink-0 flex items-center gap-2 p-1.5 pr-7 rounded-xl border border-white/10 bg-white/[0.05] max-w-[220px]"
                        >
                          {item.previewUrl && item.kind === 'image' ? (
                            <img
                              src={item.previewUrl}
                              alt={item.file.name}
                              className="h-11 w-11 rounded-lg object-cover shrink-0 border border-white/10"
                            />
                          ) : item.previewUrl && item.kind === 'video' ? (
                            <video
                              src={item.previewUrl}
                              muted
                              className="h-11 w-11 rounded-lg object-cover shrink-0 border border-white/10 bg-black"
                            />
                          ) : (
                            <div className="h-10 w-10 rounded-lg bg-secondary/70 flex items-center justify-center shrink-0">
                              {item.kind === 'voice' ? (
                                <button
                                  type="button"
                                  data-no-dark
                                  data-no-global-motion
                                  onClick={() => {
                                    if (!item.previewUrl) return;
                                    if (!previewAudioRef.current || previewAudioRef.current.src !== item.previewUrl) {
                                      previewAudioRef.current?.pause();
                                      const a = new Audio(item.previewUrl);
                                      a.onended = () => setPreviewPlaying(false);
                                      previewAudioRef.current = a;
                                    }
                                    if (previewPlaying) {
                                      previewAudioRef.current.pause();
                                      setPreviewPlaying(false);
                                    } else {
                                      void previewAudioRef.current.play().then(() => setPreviewPlaying(true)).catch(() => {});
                                    }
                                  }}
                                  title={previewPlaying ? 'Pause preview' : 'Play preview'}
                                  aria-label={previewPlaying ? 'Pause preview' : 'Play preview'}
                                  className="h-8 w-8 rounded-full bg-cyan-400/20 text-cyan-300 flex items-center justify-center hover:bg-cyan-400/30 transition"
                                >
                                  {previewPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
                                </button>
                              ) : (
                                <FileText className="h-4 w-4 text-primary" />
                              )}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-[11px] font-medium truncate">{item.file.name}</p>
                            <p className="text-[10px] text-muted-foreground">{formatFileSize(item.file.size)}</p>
                          </div>
                          <button
                            type="button"
                            data-no-dark
                            data-no-global-motion
                            onClick={() => removePendingAttachment(item.id)}
                            aria-label="Remove attachment"
                            className="absolute right-1.5 top-1.5 h-5 w-5 rounded-full bg-transparent hover:bg-white/10 flex items-center justify-center text-muted-foreground hover:text-white transition"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {replyTo && (
                    <div className="flex items-center gap-2 mb-1.5 px-2 py-1 rounded-lg bg-secondary/50 text-[11px]">
                      <Reply className="h-3 w-3 text-primary" />
                      <span className="flex-1 truncate">{preview(replyTo)}</span>
                      <button onClick={() => setReplyTo(null)}><X className="h-3 w-3" /></button>
                    </div>
                  )}

                  {/* smart quick replies strip (controlled by + menu toggle & X dismiss) */}
                  {smartRepliesOn && (
                    <div className="flex items-center gap-1.5 mb-1.5 overflow-x-auto no-scrollbar">
                      <button
                        type="button"
                        onClick={() => void suggestReplies(true)}
                        disabled={aiBusy}
                        className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] border border-cyan-300/40 bg-cyan-400/10 text-cyan-200 hover:bg-cyan-400/20 transition"
                      >
                        {aiBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Bot className="h-3 w-3" />} Smart replies
                      </button>
                      {(quickReplies.length ? quickReplies : ['Got it!', 'Sounds good 👍', 'Talk soon']).map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => setText(q)}
                          className="shrink-0 px-2.5 py-1 rounded-full text-[10px] border border-white/10 bg-white/[0.04] hover:bg-white/[0.1] transition"
                        >
                          {q}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setSmartRepliesOn(false)}
                        title="Hide smart replies"
                        aria-label="Hide smart replies"
                        className="ml-auto shrink-0 h-6 w-6 rounded-full flex items-center justify-center text-muted-foreground hover:text-white hover:bg-white/10 transition"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}

                  <div className="flex items-end gap-1.5">
                    <Popover open={plusOpen} onOpenChange={setPlusOpen}>
                      <PopoverTrigger asChild>
                        <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0 rounded-full bg-secondary/60">
                          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent side="top" align="start" className="w-52 p-1.5 z-[130]">
                        <div className="w-full flex items-center justify-between px-2.5 py-1.5 text-[11px]">
                          <span className="text-muted-foreground">HD</span>
                          <Switch checked={hdMedia} onCheckedChange={setHdMedia} />
                        </div>
                        <div className="w-full flex items-center justify-between px-2.5 py-1.5 mb-1 border-b border-border/40 text-[11px]">
                          <span className="text-muted-foreground">Smart replies</span>
                          <Switch checked={smartRepliesOn} onCheckedChange={setSmartRepliesOn} />
                        </div>
                        {[
                          { icon: ImageIcon, label: 'Media', fn: () => { setPlusOpen(false); imgInput.current?.click(); } },
                          { icon: FileText, label: 'File', fn: () => { setPlusOpen(false); fileInput.current?.click(); } },
                          { icon: Mic, label: 'Audio', fn: () => { setPlusOpen(false); audioInput.current?.click(); } },
                          { icon: MapPin, label: 'Location', fn: shareLocation },
                          { icon: MonitorPlay, label: 'Snapshot', fn: screenSnapshot },
                          { icon: PenLine, label: 'Canvas', fn: () => { setPlusOpen(false); setCanvasOpen(true); } },
                          ...(isGroupThread ? [] : [
                            { icon: ShieldCheck, label: 'Deal', fn: () => { setPlusOpen(false); setEscrowOpen(true); } },
                            { icon: Lock, label: 'Secret', fn: () => { setPlusOpen(false); setVaultOpen(true); } },
                            { icon: Pin, label: 'Pin', fn: openPinPicker },
                          ]),
                        ].map((a) => (
                          <button
                            key={a.label}
                            type="button"
                            data-no-dark
                            data-no-global-motion
                            onClick={a.fn}
                            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-[12px] bg-transparent hover:bg-white/[0.06] text-foreground transition text-left"
                          >
                            <a.icon className="h-3.5 w-3.5 text-cyan-300" /> {a.label}
                          </button>
                        ))}
                      </PopoverContent>
                    </Popover>

                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9 shrink-0 rounded-full bg-secondary/60"
                      onClick={() => imgInput.current?.click()}
                      title="Attach media"
                      aria-label="Attach media"
                    >
                      <ImageIcon className="h-4 w-4 text-cyan-300" />
                    </Button>

                    <div className="flex-1 relative">
                      <Textarea
                        value={text}
                        onChange={(e) => onType(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
                        onPaste={(e) => {
                          const items = e.clipboardData?.items;
                          if (!items) return;
                          for (const item of Array.from(items)) {
                            if (item.type.startsWith('image/')) {
                              const file = item.getAsFile();
                              if (file) {
                                e.preventDefault();
                                stageAttachment(file, 'image');
                                return;
                              }
                            }
                          }
                        }}
                        placeholder={isGroupThread && activeGroup ? `Message ${activeGroup.group_name}…` : 'Write a secure message…'} rows={1}
                        className="min-h-9 max-h-32 py-2 pr-12 resize-none text-[13px] bg-secondary/40 thin-scroll"
                      />
                      {(text.length > 0 || recording) && (
                        <div className="absolute right-3 bottom-2.5 flex items-end gap-[2px] h-3.5 pointer-events-none">
                          {[0, 1, 2, 3, 4].map((i) => (
                            <span key={i} style={{ animationDelay: `${i * 90}ms` }}
                              className="w-[2px] h-full rounded-full bg-cyan-300/80 animate-pulse" />
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Dynamic single Mic <-> White Send button */}
                    {text.trim().length > 0 || pendingAttachments.length > 0 ? (
                      <button
                        type="button"
                        data-no-dark
                        data-no-global-motion
                        onClick={() => void send()}
                        disabled={uploading}
                        aria-label="Send message"
                        className="h-9 w-9 shrink-0 rounded-full flex items-center justify-center bg-white text-black hover:bg-neutral-200 shadow-sm active:scale-95 transition-all disabled:opacity-50"
                      >
                        {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-no-dark
                        data-no-global-motion
                        onClick={() => void toggleRecord()}
                        title={recording ? 'Stop recording' : 'Record voice note'}
                        aria-label={recording ? 'Stop recording' : 'Record voice note'}
                        className={`h-9 w-9 shrink-0 rounded-full flex items-center justify-center transition-all active:scale-95 ${
                          recording
                            ? 'bg-destructive text-destructive-foreground animate-pulse'
                            : 'bg-secondary/60 text-cyan-300 hover:bg-secondary'
                        }`}
                      >
                        {recording ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-4 w-4" />}
                      </button>
                    )}
                  </div>
                  <input ref={imgInput} type="file" accept="image/*,video/*" multiple hidden
                    onChange={(e) => { const files = Array.from(e.target.files ?? []); if (files.length) stageAttachments(files); e.target.value = ''; }} />
                  <input ref={audioInput} type="file" accept="audio/*" multiple hidden
                    onChange={(e) => { const files = Array.from(e.target.files ?? []); if (files.length) stageAttachments(files, 'voice'); e.target.value = ''; }} />
                  <input ref={fileInput} type="file" multiple hidden
                    onChange={(e) => { const files = Array.from(e.target.files ?? []); if (files.length) stageAttachments(files, 'file'); e.target.value = ''; }} />
                </div>
                )}
              </>
            )}
          </motion.section>
        </AnimatePresence>
      </div>

      {!active && !isGroupThread && (
        <ChatAIAssistant context={thread.slice(-25).map((m) => `${m.sender_id === user.id ? 'Me' : activeName}: ${m.content || preview(m)}`).join('\n')} />
      )}

      <NewChatModal open={newChat} onOpenChange={setNewChat} onPick={(p) => { setActiveGroupId(null); addContact(p); }} onCreateGroup={handleCreateGroup} />

      <GroupInfoDrawer
        open={groupInfoOpen}
        onOpenChange={setGroupInfoOpen}
        group={activeGroup}
        currentUserId={user.id}
        onRenameGroup={handleRenameGroup}
        onAddMember={handleAddGroupMember}
        onRemoveMember={handleRemoveGroupMember}
        onLeaveGroup={handleLeaveGroup}
      />

      {lightbox?.media_url && (
        <MediaLightbox path={lightbox.media_url} kind={lightbox.kind} name={lightbox.metadata?.name} onClose={() => setLightbox(null)} />
      )}

      {(active || isGroupThread) && (
        <ChatCanvas
          open={canvasOpen} onOpenChange={setCanvasOpen}
          onSendImage={(f) => upload(f, 'image', { canvas: true })}
          onSendCode={(code) => insertMsg({ kind: 'code', content: code })}
        />
      )}

      {active && (
        <EscrowDialog
          open={escrowOpen} onOpenChange={setEscrowOpen}
          userId={user.id} peerId={active} envTag={envTag}
          onPosted={(title, id) => insertMsg({ kind: 'deal', content: title, metadata: { dealId: id } })}
        />
      )}

      {/* PIN-locked Vault Dialog */}
      <ChatPortalModal
        open={vaultPinOpen}
        onOpenChange={setVaultPinOpen}
        maxWidthClass="max-w-sm"
        title={<><KeyRound className="h-4 w-4 text-primary" /> Hidden Vault PIN</>}
        description={
          typeof window !== 'undefined' && localStorage.getItem('averia.vault.pin')
            ? 'Enter your PIN to reveal vault-locked chats.'
            : 'Create a 4+ digit PIN to lock sensitive chats inside the Hidden Vault.'
        }
      >
        <Input
          type="password"
          inputMode="numeric"
          value={vaultPinInput}
          onChange={(e) => setVaultPinInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') submitVaultPin(); }}
          placeholder="Enter 4+ digit PIN"
          className="text-center tracking-[0.4em] font-mono bg-secondary/40"
          autoFocus
        />
        <Button className="w-full" onClick={submitVaultPin}>Unlock Vault</Button>
      </ChatPortalModal>

      {/* Encrypted one-time code vault */}
      <ChatPortalModal
        open={vaultOpen}
        onOpenChange={setVaultOpen}
        title={<><Lock className="h-4 w-4 text-cyan-300" /> Self-destruct code vault</>}
        description="The snippet is wiped from the database the moment the recipient reads it."
      >
        <Textarea value={vaultCode} onChange={(e) => setVaultCode(e.target.value)} rows={7}
          placeholder="Paste secret code / credentials…" className="font-mono text-xs bg-secondary/40 thin-scroll" />
        <Button className="w-full" onClick={sendVault} disabled={!vaultCode.trim()}>Send one-time snippet</Button>
      </ChatPortalModal>

      {/* Pin workspace item */}
      <ChatPortalModal
        open={pinPickerOpen}
        onOpenChange={setPinPickerOpen}
        title={<><Pin className="h-4 w-4 text-cyan-300" /> Pin workspace item</>}
        description={`Attach a live ${isJoint ? 'joint' : 'personal'} workspace note or task into this thread.`}
      >
        <div className="max-h-80 overflow-y-auto space-y-1 thin-scroll">
          {pinItems.length === 0 ? (
            <div className="text-center py-6 space-y-3">
              <p className="text-xs text-muted-foreground">No workspace items found</p>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setPinPickerOpen(false);
                  navigate('/projects');
                }}
                className="gap-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" /> Create Note in Projects
              </Button>
            </div>
          ) : (
            pinItems.map((it) => (
              <button
                key={it.id}
                type="button"
                data-no-dark
                data-no-global-motion
                onClick={() => pinItem(it)}
                className="w-full text-left px-2.5 py-2 rounded-lg bg-transparent hover:bg-white/[0.06] border border-transparent hover:border-primary/30 transition"
              >
                <p className="text-[12px] font-medium truncate">{it.title || 'Untitled'}</p>
                <p className="text-[10px] text-muted-foreground truncate">{it.content || it.kind}</p>
              </button>
            ))
          )}
        </div>
      </ChatPortalModal>

      {/* Export */}
      <ChatPortalModal
        open={exportOpen}
        onOpenChange={setExportOpen}
        title={<><FileDown className="h-4 w-4 text-cyan-300" /> Export thread</>}
        description="Download an AES-256 encrypted archive, or a printable PDF transcript."
      >
        <Input type="password" value={exportPwd} onChange={(e) => setExportPwd(e.target.value)}
          placeholder="Archive password" className="h-8 text-xs bg-secondary/40" />
        <div className="flex gap-2">
          <Button size="sm" className="flex-1" onClick={() => doExport('json')}>Encrypted JSON</Button>
          <Button size="sm" variant="outline" className="flex-1" onClick={() => doExport('pdf')}>Printable PDF</Button>
        </div>
      </ChatPortalModal>

      {/* Mass broadcast */}
      <ChatPortalModal
        open={massOpen}
        onOpenChange={setMassOpen}
        title={<><Megaphone className="h-4 w-4 text-cyan-300" /> Mass broadcast</>}
        description="Send one alert to many verified contacts at once."
      >
        <div className="max-h-52 overflow-y-auto thin-scroll space-y-1">
          {contacts.map((c) => (
            <label key={c.userId} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-secondary/40 cursor-pointer">
              <input type="checkbox" checked={massSel.includes(c.userId)}
                onChange={(e) => setMassSel((s) => (e.target.checked ? [...s, c.userId] : s.filter((x) => x !== c.userId)))} />
              <UserAvatar url={c.avatar} name={c.name} size="sm" />
              <span className="text-[12px]">{c.name}</span>
            </label>
          ))}
        </div>
        <Textarea value={massText} onChange={(e) => setMassText(e.target.value)} rows={3}
          placeholder="Broadcast message…" className="text-xs bg-secondary/40" />
        <Button size="sm" className="w-full" disabled={!massText.trim() || !massSel.length} onClick={sendBroadcast}>
          Broadcast to {massSel.length} contacts
        </Button>
      </ChatPortalModal>

      {/* Contact Info Drawer & Forward Modal */}
      {active && activeProfile && (
        <ContactInfoDrawer
          open={contactInfoOpen}
          onClose={() => setContactInfoOpen(false)}
          profile={activeProfile}
          online={online.includes(active)}
          muted={Boolean(activeRow?.muted)}
          guardOn={guardOn}
          onToggleMute={(v) => setRowFlag(active, { muted: v })}
          onToggleGuard={(v) => setRowFlag(active, { guard: v })}
          onClearChat={() => void clearThread()}
          onRemoveContact={() => void removeContact(active)}
          mediaMessages={sharedVisual}
          fileMessages={sharedFiles}
          linkMessages={thread.filter((m) => m.kind === 'text' && URL_RE.test(m.content || ''))}
          onOpenLightbox={(m) => setLightbox(m)}
        />
      )}

      <ForwardMessageModal
        open={forwardOpen}
        onOpenChange={setForwardOpen}
        contacts={contacts.map((c) => ({
          userId: c.userId,
          name: c.name,
          avatar: c.avatar ?? null,
          averiaId: c.averiaId ?? undefined,
        }))}
        count={forwardTargets.length}
        onSelectTarget={(targetUserId) => void handleForwardTo(targetUserId)}
      />

      {/* Shared media drawer */}
      <Sheet open={mediaOpen} onOpenChange={setMediaOpen}>
        <SheetContent side="right" className="w-[330px] sm:w-[400px] z-[130]">
          <SheetHeader><SheetTitle className="text-sm">Shared media</SheetTitle></SheetHeader>
          <div className="flex gap-1.5 mt-3">
            {([['visual', 'Photos & Videos'], ['voice', 'Voice Audio'], ['vault', 'Vault Files']] as const).map(([k, label]) => (
              <button key={k} onClick={() => setMediaTab(k as any)}
                className={`px-2.5 py-1 rounded-full text-[10px] border transition ${
                  mediaTab === k ? 'bg-cyan-400/15 border-cyan-300/50 text-cyan-200' : 'border-border/50 text-muted-foreground'}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="mt-3 overflow-y-auto max-h-[78vh] thin-scroll">
            {mediaTab === 'visual' && (
              <div className="grid grid-cols-2 gap-2">
                {sharedVisual.length === 0 && <p className="col-span-2 text-xs text-muted-foreground py-6 text-center">Nothing shared yet</p>}
                {sharedVisual.map((m) => (
                  <button key={m.id} onClick={() => setLightbox(m)} className="rounded-lg border border-border/50 p-1.5">
                    <ChatMedia path={m.media_url!} kind={m.kind} name={m.metadata?.name} />
                  </button>
                ))}
              </div>
            )}
            {mediaTab === 'voice' && (
              <div className="space-y-2">
                {sharedVoice.length === 0 && <p className="text-xs text-muted-foreground py-6 text-center">No voice notes yet</p>}
                {sharedVoice.map((m) => <AudioWave key={m.id} path={m.media_url!} name={m.metadata?.name} compact />)}
              </div>
            )}
            {mediaTab === 'vault' && (
              <div className="space-y-2">
                {sharedFiles.length === 0 && <p className="text-xs text-muted-foreground py-6 text-center">No files yet</p>}
                {sharedFiles.map((m) => (
                  <button key={m.id} onClick={() => setLightbox(m)}
                    className="w-full flex items-center gap-2 rounded-lg border border-border/50 px-2 py-2 text-left">
                    <FileText className="h-4 w-4 text-cyan-300 shrink-0" />
                    <span className="text-[11px] truncate flex-1">{m.metadata?.name || m.content}</span>
                    <Download className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

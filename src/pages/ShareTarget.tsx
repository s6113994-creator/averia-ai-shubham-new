import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Bot,
  Check,
  FileText,
  Film,
  Loader2,
  MessageSquare,
  Music,
  Search,
  Send,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { UserAvatar } from '@/components/UserAvatar';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { pushUserNotification } from '@/lib/activityLedger';
import {
  clearPendingSharePayload,
  getPendingSharePayload,
  saveAveriaAIShareHandoff,
  savePendingSharePayload,
  type SharedPayload,
} from '@/lib/shareTarget';
import { toast } from 'sonner';

const sb = supabase as any;

interface ThreadContact {
  userId: string;
  name: string;
  avatar: string | null;
  averiaId?: string | null;
}

export default function ShareTarget() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [payload, setPayload] = useState<SharedPayload | null>(() => getPendingSharePayload());
  const [mode, setMode] = useState<'choose' | 'chat'>('choose');
  const [contacts, setContacts] = useState<ThreadContact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  // Also support web share / query params (?text=...&title=...)
  useEffect(() => {
    const qText = searchParams.get('text') || searchParams.get('url') || '';
    const qTitle = searchParams.get('title') || searchParams.get('subject') || '';
    if (qText || qTitle) {
      const next: SharedPayload = {
        subject: qTitle,
        text: qText,
        files: payload?.files ?? [],
        receivedAt: Date.now(),
      };
      savePendingSharePayload(next);
      setPayload(next);
    } else if (!payload) {
      setPayload(getPendingSharePayload());
    }
  }, [searchParams]);

  // Load User Chat threads when entering User Chat chooser
  useEffect(() => {
    if (mode !== 'chat' || !user) return;
    let alive = true;
    setLoadingContacts(true);
    (async () => {
      try {
        const [{ data: cts }, { data: msgs }] = await Promise.all([
          sb
            .from('chat_contacts')
            .select('contact_id, contact_user_id')
            .eq('owner_id', user.id)
            .eq('environment_context', 'personal'),
          sb
            .from('user_personal_chats')
            .select('sender_id, receiver_id, created_at')
            .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`)
            .order('created_at', { ascending: false })
            .limit(120),
        ]);

        const ids = new Set<string>();
        (cts ?? []).forEach((r: any) => {
          const cid = r.contact_id || r.contact_user_id;
          if (cid && cid !== user.id) ids.add(cid);
        });
        (msgs ?? []).forEach((m: any) => {
          const peer = m.sender_id === user.id ? m.receiver_id : m.sender_id;
          if (peer && peer !== user.id) ids.add(peer);
        });

        const idArray = Array.from(ids);
        let resolved: any[] = [];
        if (idArray.length > 0) {
          try {
            const rpc = await sb.rpc('get_public_profiles', { user_ids: idArray });
            if (!rpc.error && Array.isArray(rpc.data)) resolved = rpc.data;
          } catch {}
          if (resolved.length === 0) {
            const { data: pr } = await supabase
              .from('profiles')
              .select('user_id, full_name, display_name, username, avatar_url, averia_id')
              .in('user_id', idArray);
            resolved = pr ?? [];
          }
        }

        const profileMap = Object.fromEntries(resolved.map((p: any) => [p.user_id, p]));
        const list: ThreadContact[] = idArray.map((id) => {
          const p = profileMap[id];
          return {
            userId: id,
            name: p?.display_name || p?.full_name || (p?.username ? `@${p.username}` : 'Averia User'),
            avatar: p?.avatar_url ?? null,
            averiaId: p?.averia_id ?? null,
          };
        });

        if (alive) setContacts(list);
      } finally {
        if (alive) setLoadingContacts(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [mode, user]);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.averiaId || '').toLowerCase().includes(q),
    );
  }, [contacts, search]);

  const combinedText = useMemo(() => {
    const parts = [payload?.subject?.trim(), payload?.text?.trim()].filter(Boolean);
    return Array.from(new Set(parts)).join('\n');
  }, [payload]);

  const handleOpenAgenticAI = () => {
    if (payload) {
      saveAveriaAIShareHandoff(payload);
    }
    clearPendingSharePayload();
    navigate('/averia-ai?share=1');
  };

  const toggleContact = (userId: string) => {
    setSelectedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const handleSendToChats = async () => {
    if (!user || !payload || selectedIds.length === 0) return;
    setSending(true);
    try {
      const uploadedItems: {
        kind: 'image' | 'video' | 'voice' | 'file';
        media_url: string;
        name: string;
        size: number;
      }[] = [];

      for (const item of payload.files) {
        if (!item.file) continue;
        const kind: 'image' | 'video' | 'voice' | 'file' = item.mimeType.startsWith('image/')
          ? 'image'
          : item.mimeType.startsWith('video/')
            ? 'video'
            : item.mimeType.startsWith('audio/')
              ? 'voice'
              : 'file';

        const safeFileName = item.name.replace(/[^\w.\-]/g, '_');
        const path = `${user.id}/${crypto.randomUUID()}-${safeFileName}`;
        const { error: upErr } = await supabase.storage
          .from('chat-media')
          .upload(path, item.file, { contentType: item.mimeType });
        if (upErr) {
          toast.error(`Failed to upload ${item.name}: ${upErr.message}`);
          continue;
        }
        uploadedItems.push({ kind, media_url: path, name: item.name, size: item.size });
      }

      for (const targetId of selectedIds) {
        if (uploadedItems.length > 0) {
          for (let i = 0; i < uploadedItems.length; i++) {
            const media = uploadedItems[i];
            const caption = i === 0 ? combinedText : '';
            await sb.from('user_personal_chats').insert({
              sender_id: user.id,
              receiver_id: targetId,
              kind: media.kind,
              media_url: media.media_url,
              content: caption || (media.kind === 'file' ? media.name : ''),
              metadata: { name: media.name, size: media.size, shared: true },
            });
          }
        } else if (combinedText) {
          await sb.from('user_personal_chats').insert({
            sender_id: user.id,
            receiver_id: targetId,
            kind: 'text',
            content: combinedText,
            metadata: { shared: true },
          });
        }

        void pushUserNotification({
          userId: targetId,
          type: 'message',
          title: 'New shared message',
          body: (combinedText || uploadedItems[0]?.name || 'Shared attachment').slice(0, 140),
          actionUrl: '/chat',
        });
      }

      try {
        localStorage.setItem('averia_active_thread_id', selectedIds[0]);
      } catch {}
      clearPendingSharePayload();
      toast.success(`Sent to ${selectedIds.length} chat${selectedIds.length > 1 ? 's' : ''}`);
      navigate('/chat');
    } catch (err: any) {
      toast.error(err?.message || 'Could not send shared content');
    } finally {
      setSending(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-background text-foreground flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#10121b]/95 p-5 shadow-2xl space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center">
              <Share2 className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h1 className="text-sm font-semibold">Share to Averia AI</h1>
              <p className="text-[11px] text-muted-foreground">
                Choose where to send your shared content
              </p>
            </div>
          </div>
          <button
            type="button"
            data-no-dark
            data-no-global-motion
            onClick={() => {
              clearPendingSharePayload();
              navigate('/averia-ai');
            }}
            aria-label="Close"
            className="h-8 w-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-white hover:bg-white/10 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Shared content preview */}
        {!payload || (!combinedText && payload.files.length === 0) ? (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-center text-xs text-muted-foreground">
            No shared content detected. Share text, links, photos, videos, or audio from another app.
          </div>
        ) : (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2.5">
            {combinedText && (
              <p className="text-xs text-zinc-200 whitespace-pre-wrap break-words line-clamp-4">
                {combinedText}
              </p>
            )}
            {payload.files.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto thin-scroll pb-0.5">
                {payload.files.map((f, idx) => (
                  <div
                    key={`${f.name}-${idx}`}
                    className="shrink-0 flex items-center gap-2 p-1.5 rounded-lg border border-white/10 bg-black/30 max-w-[180px]"
                  >
                    {f.previewUrl && f.mimeType.startsWith('image/') ? (
                      <img src={f.previewUrl} alt={f.name} className="h-10 w-10 rounded object-cover shrink-0" />
                    ) : f.mimeType.startsWith('video/') ? (
                      <div className="h-10 w-10 rounded bg-white/10 flex items-center justify-center shrink-0">
                        <Film className="h-4 w-4 text-cyan-300" />
                      </div>
                    ) : f.mimeType.startsWith('audio/') ? (
                      <div className="h-10 w-10 rounded bg-white/10 flex items-center justify-center shrink-0">
                        <Music className="h-4 w-4 text-emerald-300" />
                      </div>
                    ) : (
                      <div className="h-10 w-10 rounded bg-white/10 flex items-center justify-center shrink-0">
                        <FileText className="h-4 w-4 text-primary" />
                      </div>
                    )}
                    <span className="text-[11px] truncate">{f.name}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {mode === 'choose' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Option A: Averia Agentic AI */}
            <button
              type="button"
              data-no-dark
              data-no-global-motion
              onClick={handleOpenAgenticAI}
              className="group flex flex-col items-start gap-2.5 p-4 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] hover:border-primary/40 transition text-left"
            >
              <div className="h-10 w-10 rounded-full bg-violet-500/20 border border-violet-400/30 flex items-center justify-center text-violet-300">
                <Bot className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold flex items-center gap-1.5">
                  Averia Agentic AI
                  <Sparkles className="h-3.5 w-3.5 text-violet-300" />
                </p>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Open the AI chatbox pre-filled with your shared text, link, or media.
                </p>
              </div>
            </button>

            {/* Option B: User Chat */}
            <button
              type="button"
              data-no-dark
              data-no-global-motion
              onClick={() => {
                if (!user) {
                  toast.info('Please sign in to send to User Chat');
                  navigate('/auth');
                  return;
                }
                setMode('chat');
              }}
              className="group flex flex-col items-start gap-2.5 p-4 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] hover:border-emerald-400/40 transition text-left"
            >
              <div className="h-10 w-10 rounded-full bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
                <MessageSquare className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold">User Chat</p>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Pick one or more User Chat threads and send immediately.
                </p>
              </div>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-xs px-2"
                onClick={() => setMode('choose')}
              >
                ← Back
              </Button>
              <span className="text-xs text-muted-foreground">
                {selectedIds.length} selected
              </span>
            </div>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search contacts…"
                className="pl-8 h-9 text-xs bg-secondary/40"
              />
            </div>

            <div className="max-h-64 overflow-y-auto thin-scroll space-y-1">
              {loadingContacts ? (
                <div className="py-8 flex justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                </div>
              ) : filteredContacts.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-6">
                  No User Chat threads found
                </p>
              ) : (
                filteredContacts.map((c) => {
                  const isSel = selectedIds.includes(c.userId);
                  return (
                    <button
                      key={c.userId}
                      type="button"
                      data-no-dark
                      data-no-global-motion
                      onClick={() => toggleContact(c.userId)}
                      className={`w-full flex items-center gap-3 p-2.5 rounded-xl border transition text-left ${
                        isSel
                          ? 'bg-emerald-500/15 border-emerald-400/40'
                          : 'bg-transparent border-transparent hover:bg-white/[0.06]'
                      }`}
                    >
                      <UserAvatar url={c.avatar} name={c.name} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{c.name}</p>
                        {c.averiaId && (
                          <p className="text-[10px] font-mono text-primary truncate">{c.averiaId}</p>
                        )}
                      </div>
                      <div
                        className={`h-5 w-5 rounded-full flex items-center justify-center border ${
                          isSel
                            ? 'bg-emerald-400 border-emerald-400 text-black'
                            : 'border-white/25'
                        }`}
                      >
                        {isSel && <Check className="h-3 w-3" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <Button
              type="button"
              onClick={() => void handleSendToChats()}
              disabled={sending || selectedIds.length === 0 || (!combinedText && payload?.files.length === 0)}
              className="w-full gap-2 bg-[#00a884] text-[#0b141a] hover:bg-[#06cf9c]"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {sending
                ? 'Sending…'
                : `Send to ${selectedIds.length || ''} ${selectedIds.length === 1 ? 'Chat' : 'Chats'}`}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  MessageSquarePlus,
  Fingerprint,
  UserPlus,
  Users,
  Check,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';

const sb = supabase as any;

export interface ChatProfile {
  user_id: string;
  full_name: string | null;
  display_name: string | null;
  username?: string | null;
  avatar_url: string | null;
  averia_id: string;
  online_status?: string | null;
}

export interface GroupCreatePayload {
  name: string;
  avatarUrl: string | null;
  members: ChatProfile[];
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onPick: (p: ChatProfile) => void;
  onCreateGroup?: (payload: GroupCreatePayload) => Promise<void> | void;
}

/**
 * Dual-mode modal: Direct Chat (1-on-1) or New Group (multi-contact WhatsApp/Telegram style).
 * Uses safe RPC `search_user_by_averia_id_or_username` (never leaks email).
 */
export function NewChatModal({ open, onOpenChange, onPick, onCreateGroup }: Props) {
  const { user } = useAuth();
  const [mode, setMode] = useState<'direct' | 'group'>('direct');
  const [q, setQ] = useState('');
  const [items, setItems] = useState<ChatProfile[]>([]);
  const [loading, setLoading] = useState(false);

  // Group creation state
  const [groupName, setGroupName] = useState('');
  const [groupAvatar, setGroupAvatar] = useState('');
  const [selected, setSelected] = useState<ChatProfile[]>([]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open) {
      setQ('');
      setItems([]);
      setMode('direct');
      setGroupName('');
      setGroupAvatar('');
      setSelected([]);
      return;
    }
    let active = true;
    const term = q.trim();
    if (!term) { setItems([]); return; }
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const rpcRes = await sb.rpc('search_user_by_averia_id_or_username', { query: term });
        if (!rpcRes.error && Array.isArray(rpcRes.data)) {
          if (active) { setItems(rpcRes.data as ChatProfile[]); setLoading(false); }
          return;
        }
      } catch {}

      const upper = term.toUpperCase();
      const idCandidate = upper.startsWith('AV-') ? upper : `AV-${upper}`;
      const { data } = await supabase
        .from('profiles')
        .select('user_id, full_name, display_name, avatar_url, averia_id')
        .neq('user_id', user?.id ?? '')
        .or(`averia_id.ilike.${idCandidate}%,display_name.ilike.%${term}%,full_name.ilike.%${term}%`)
        .limit(12);
      if (active) { setItems((data ?? []) as ChatProfile[]); setLoading(false); }
    }, 220);
    return () => { active = false; clearTimeout(t); };
  }, [q, open, user?.id]);

  const toggleMember = (p: ChatProfile) => {
    setSelected((prev) =>
      prev.some((m) => m.user_id === p.user_id)
        ? prev.filter((m) => m.user_id !== p.user_id)
        : [...prev, p]
    );
  };

  const handleCreate = async () => {
    if (!onCreateGroup) return;
    const cleanName = groupName.trim();
    if (!cleanName) {
      toast.error('Please enter a group name');
      return;
    }
    if (selected.length < 1) {
      toast.error('Select at least 1 contact for the group');
      return;
    }
    setCreating(true);
    try {
      await onCreateGroup({
        name: cleanName,
        avatarUrl: groupAvatar.trim() || null,
        members: selected,
      });
      onOpenChange(false);
    } finally {
      setCreating(false);
    }
  };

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
        className="chat-modal-locked relative w-full max-w-md max-h-[85vh] overflow-y-auto my-auto rounded-2xl bg-[#10121b]/95 border border-white/10 p-6 shadow-2xl thin-scroll space-y-4"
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
          <h2 className="font-heading text-sm font-semibold flex items-center gap-2 text-foreground">
            {mode === 'direct' ? (
              <><Fingerprint className="h-5 w-5 text-primary" /> Find Contact by Averia ID</>
            ) : (
              <><Users className="h-5 w-5 text-primary" /> Create New Group</>
            )}
          </h2>
          <p className="text-xs text-muted-foreground">
            {mode === 'direct'
              ? 'Search by permanent AV-XXXXXXXX ID or @username. Emails are never exposed.'
              : 'Name your group and select multiple Averia contacts.'}
          </p>
        </div>

        {/* Mode Switcher */}
        {onCreateGroup && (
          <div className="flex gap-1.5 p-1 rounded-xl bg-secondary/40">
            <button
              type="button"
              onClick={() => setMode('direct')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition ${
                mode === 'direct' ? 'bg-white text-black shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Direct Chat
            </button>
            <button
              type="button"
              onClick={() => setMode('group')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition flex items-center justify-center gap-1.5 ${
                mode === 'group' ? 'bg-white text-black shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Users className="h-3.5 w-3.5" /> New Group
            </button>
          </div>
        )}

        {mode === 'group' && (
          <div className="space-y-2">
            <Input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Group name (e.g. Core Team)"
              className="bg-secondary/40 text-sm"
            />
            <div className="relative">
              <ImageIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={groupAvatar}
                onChange={(e) => setGroupAvatar(e.target.value)}
                placeholder="Optional avatar image URL…"
                className="pl-9 bg-secondary/40 text-xs"
              />
            </div>

            {selected.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {selected.map((m) => (
                  <button
                    key={m.user_id}
                    type="button"
                    onClick={() => toggleMember(m)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/15 border border-primary/30 text-[11px] font-medium text-primary"
                  >
                    {m.display_name || m.full_name || 'User'} ×
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="AV-XXXXXXXX or @username…"
            className="pl-9 bg-secondary/40 font-mono placeholder:font-sans"
            autoFocus={mode === 'direct'}
          />
        </div>

        <div className="max-h-60 overflow-y-auto space-y-1 thin-scroll">
          {!q.trim() && (
            <p className="text-sm text-muted-foreground text-center py-5">
              Enter an Averia ID or @username to search
            </p>
          )}
          {loading && q.trim() && <p className="text-sm text-muted-foreground text-center py-5">Searching…</p>}
          {!loading && q.trim() && items.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-5">No matching Averia account found</p>
          )}
          {items.map((p) => {
            const name = p.display_name || p.full_name || 'Averia User';
            const isSel = selected.some((m) => m.user_id === p.user_id);
            return (
              <button
                key={p.user_id}
                type="button"
                onClick={() => {
                  if (mode === 'group') {
                    toggleMember(p);
                  } else {
                    onPick(p);
                    onOpenChange(false);
                  }
                }}
                className={`w-full flex items-center gap-3 p-2.5 rounded-lg transition-colors text-left border ${
                  isSel
                    ? 'bg-primary/15 border-primary/40'
                    : 'hover:bg-primary/10 border-transparent hover:border-primary/30'
                }`}
              >
                <div className="relative w-9 h-9 rounded-full bg-primary/20 flex items-center justify-center overflow-hidden shrink-0">
                  {p.avatar_url ? <img src={p.avatar_url} alt="" className="w-full h-full object-cover" />
                    : <span className="text-sm font-semibold">{name.charAt(0).toUpperCase()}</span>}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm truncate flex items-center gap-1.5">
                    {name}
                    {p.username && <span className="text-[11px] text-muted-foreground font-normal">@{p.username}</span>}
                  </p>
                  <p className="text-[11px] font-mono text-primary truncate">{p.averia_id}</p>
                </div>
                {mode === 'group' ? (
                  <div className={`h-5 w-5 rounded-full flex items-center justify-center border ${
                    isSel ? 'bg-primary border-primary text-black' : 'border-white/25'
                  }`}>
                    {isSel && <Check className="h-3 w-3" />}
                  </div>
                ) : (
                  <div className="flex items-center gap-1 text-[11px] text-primary shrink-0">
                    <UserPlus className="h-3.5 w-3.5" />
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {mode === 'group' && (
          <Button
            type="button"
            onClick={() => void handleCreate()}
            disabled={creating || !groupName.trim() || selected.length === 0}
            className="w-full"
          >
            {creating ? 'Creating Group…' : `Create Group (${selected.length} selected)`}
          </Button>
        )}
      </div>
    </div>,
    document.body,
  );
}

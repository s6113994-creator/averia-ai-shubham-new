import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Search, UserPlus, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { UserAvatar } from '@/components/UserAvatar';
import { supabase } from '@/integrations/supabase/client';
import type { ChatProfile } from '@/components/chat/NewChatModal';

const sb = supabase as any;

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  excludeIds: string[];
  onInvite: (profile: ChatProfile) => Promise<void> | void;
}

export function AddParticipantModal({ open, onOpenChange, excludeIds, onInvite }: Props) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ChatProfile[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) { setQ(''); setResults([]); setLoading(false); return; }
    const term = q.trim();
    if (!term) { setResults([]); setLoading(false); return; }
    let alive = true;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await sb.rpc('search_user_by_averia_id_or_username', { query: term });
        if (!res.error && Array.isArray(res.data) && alive) {
          const skip = new Set(excludeIds.map((id) => id.trim().toLowerCase()));
          setResults((res.data as ChatProfile[]).filter((p) => !skip.has(p.user_id.trim().toLowerCase())));
          setLoading(false);
          return;
        }
      } catch {}
      if (alive) setLoading(false);
    }, 220);
    return () => { alive = false; clearTimeout(t); };
  }, [q, open, excludeIds]);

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
        className="chat-modal-locked relative w-full max-w-sm max-h-[85vh] overflow-y-auto my-auto rounded-2xl bg-[#10121b]/95 border border-white/10 p-6 shadow-2xl thin-scroll space-y-4"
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
          <h2 className="font-heading text-base font-semibold flex items-center gap-2 text-foreground">
            <UserPlus className="h-4 w-4 text-primary" /> Add Participant
          </h2>
          <p className="text-xs text-muted-foreground">
            Invite another Averia user to turn this into a conference call.
          </p>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="AV-XXXXXXXX or @username…"
            className="pl-9 bg-secondary/40 text-sm"
            autoFocus
          />
        </div>

        <div className="max-h-60 overflow-y-auto space-y-1 thin-scroll">
          {!q.trim() && <p className="text-xs text-muted-foreground text-center py-4">Type Averia ID or @username</p>}
          {loading && q.trim().length > 0 && <p className="text-xs text-muted-foreground text-center py-4">Searching…</p>}
          {!loading && q.trim().length > 0 && results.length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">No users found</p>
          )}
          {results.map((p) => {
            const name = p.display_name || p.full_name || 'Averia User';
            return (
              <button
                key={p.user_id}
                type="button"
                data-no-global-motion
                onClick={() => {
                  void onInvite(p);
                  onOpenChange(false);
                }}
                className="w-full flex items-center gap-2.5 p-2 rounded-lg hover:bg-primary/10 text-left transition"
              >
                <UserAvatar url={p.avatar_url} name={name} size="sm" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold truncate">{name}</p>
                  <p className="text-[10px] font-mono text-primary">{p.averia_id}</p>
                </div>
                <UserPlus className="h-4 w-4 text-emerald-400 shrink-0" />
              </button>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}

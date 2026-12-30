import { useState, useEffect } from 'react';
import { Search, UserPlus } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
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
    if (!open) { setQ(''); setResults([]); return; }
    const term = q.trim();
    if (!term) { setResults([]); return; }
    let alive = true;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await sb.rpc('search_user_by_averia_id_or_username', { query: term });
        if (!res.error && Array.isArray(res.data) && alive) {
          const skip = new Set(excludeIds);
          setResults((res.data as ChatProfile[]).filter((p) => !skip.has(p.user_id)));
          setLoading(false);
          return;
        }
      } catch {}
      if (alive) setLoading(false);
    }, 220);
    return () => { alive = false; clearTimeout(t); };
  }, [q, open, excludeIds]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-card max-w-sm z-[180]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <UserPlus className="h-4 w-4 text-primary" /> Add Participant
          </DialogTitle>
          <DialogDescription className="text-xs">
            Invite another Averia user to turn this into a conference call.
          </DialogDescription>
        </DialogHeader>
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
          {!q.trim() && <p className="text-xs text-muted-foreground text-center py-4">Search by Averia ID or @username</p>}
          {loading && <p className="text-xs text-muted-foreground text-center py-4">Searching…</p>}
          {!loading && q.trim() && results.length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">No users found</p>
          )}
          {results.map((p) => {
            const name = p.display_name || p.full_name || 'Averia User';
            return (
              <button
                key={p.user_id}
                type="button"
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
      </DialogContent>
    </Dialog>
  );
}

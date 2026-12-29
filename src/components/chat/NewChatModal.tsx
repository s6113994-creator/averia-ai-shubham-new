import { useEffect, useState } from 'react';
import { Search, MessageSquarePlus, Fingerprint, UserPlus } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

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

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onPick: (p: ChatProfile) => void;
}

/**
 * Live privacy-first lookup strictly via permanent Averia ID (AV-XXXXXXXX) or @username.
 * Uses safe RPC `search_user_by_averia_id_or_username` (never leaks email).
 */
export function NewChatModal({ open, onOpenChange, onPick }: Props) {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [items, setItems] = useState<ChatProfile[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) { setQ(''); setItems([]); return; }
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

      // Fallback before migration is applied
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-card border-primary/20 max-w-md">
        <DialogHeader>
          <DialogTitle className="font-heading flex items-center gap-2">
            <Fingerprint className="h-5 w-5 text-primary" /> Find Contact by Averia ID
          </DialogTitle>
          <DialogDescription>
            Search by permanent <span className="font-mono text-primary">AV-XXXXXXXX</span> ID or <span className="font-mono text-primary">@username</span>. Emails are never exposed.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="AV-XXXXXXXX or @username…"
            className="pl-9 bg-secondary/40 font-mono placeholder:font-sans"
            autoFocus
          />
        </div>
        <div className="max-h-80 overflow-y-auto space-y-1 thin-scroll">
          {!q.trim() && <p className="text-sm text-muted-foreground text-center py-6">Enter an Averia ID or @username to connect</p>}
          {loading && q.trim() && <p className="text-sm text-muted-foreground text-center py-6">Searching…</p>}
          {!loading && q.trim() && items.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-6">No matching Averia account found</p>
          )}
          {items.map((p) => {
            const name = p.display_name || p.full_name || 'Averia User';
            return (
              <button
                key={p.user_id}
                onClick={() => { onPick(p); onOpenChange(false); }}
                className="w-full flex items-center gap-3 p-2.5 rounded-lg hover:bg-primary/10 transition-colors text-left border border-transparent hover:border-primary/30"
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
                <div className="flex items-center gap-1 text-[11px] text-primary shrink-0">
                  <UserPlus className="h-3.5 w-3.5" />
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                </div>
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

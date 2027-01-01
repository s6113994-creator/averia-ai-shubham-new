import { Forward, Search } from 'lucide-react';
import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { UserAvatar } from '@/components/UserAvatar';

interface ContactOption {
  userId: string;
  name: string;
  avatar: string | null;
  averiaId?: string;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  contacts: ContactOption[];
  count: number;
  onSelectTarget: (targetUserId: string) => void;
}

export function ForwardMessageModal({ open, onOpenChange, contacts, count, onSelectTarget }: Props) {
  const [q, setQ] = useState('');
  const filtered = contacts.filter((c) => {
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return c.name.toLowerCase().includes(s) || (c.averiaId || '').toLowerCase().includes(s);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-card w-[calc(100%-24px)] max-w-md max-h-[85vh] overflow-y-auto thin-scroll">
        <DialogHeader>
          <DialogTitle className="text-sm flex items-center gap-2">
            <Forward className="h-4 w-4 text-primary" />
            Forward {count > 1 ? `${count} messages` : 'message'}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Choose a chat thread inside Averia AI.
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search contacts…"
            className="pl-8 h-9 text-xs bg-secondary/40"
          />
        </div>

        <div className="max-h-64 overflow-y-auto thin-scroll space-y-1">
          {filtered.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-6">No matching contacts</p>
          ) : (
            filtered.map((c) => (
              <button
                key={c.userId}
                type="button"
                onClick={() => {
                  onSelectTarget(c.userId);
                  onOpenChange(false);
                }}
                className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-primary/10 transition text-left"
              >
                <UserAvatar url={c.avatar} name={c.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{c.name}</p>
                  {c.averiaId && <p className="text-[10px] font-mono text-primary truncate">{c.averiaId}</p>}
                </div>
                <Forward className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              </button>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

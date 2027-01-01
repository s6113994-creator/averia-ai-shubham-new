import { Forward, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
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

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  if (!open) return null;

  const filtered = contacts.filter((c) => {
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return c.name.toLowerCase().includes(s) || (c.averiaId || '').toLowerCase().includes(s);
  });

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
          <h2 className="text-sm font-semibold flex items-center gap-2 text-foreground">
            <Forward className="h-4 w-4 text-primary" />
            Forward {count > 1 ? `${count} messages` : 'message'}
          </h2>
          <p className="text-xs text-muted-foreground">
            Choose a chat thread inside Averia AI.
          </p>
        </div>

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
                data-no-dark
                data-no-global-motion
                onClick={() => {
                  onSelectTarget(c.userId);
                  onOpenChange(false);
                }}
                className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-transparent hover:bg-white/[0.06] transition text-left"
              >
                <UserAvatar url={c.avatar} name={c.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate text-foreground">{c.name}</p>
                  {c.averiaId && <p className="text-[10px] font-mono text-primary truncate">{c.averiaId}</p>}
                </div>
                <Forward className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              </button>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

import { useState } from 'react';
import {
  Bell, BellOff, Copy, FileText, Image as ImageIcon, Link2, ShieldAlert, Trash2, UserX, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { UserAvatar } from '@/components/UserAvatar';
import { ChatMedia } from './ChatMedia';
import type { ChatProfile } from './NewChatModal';
import { toast } from 'sonner';

interface Props {
  open: boolean;
  onClose: () => void;
  profile: ChatProfile;
  bio?: string | null;
  online: boolean;
  muted: boolean;
  guardOn: boolean;
  onToggleMute: (v: boolean) => void;
  onToggleGuard: (v: boolean) => void;
  onClearChat: () => void;
  onRemoveContact: () => void;
  mediaMessages: any[];
  fileMessages: any[];
  linkMessages: any[];
  onOpenLightbox: (m: any) => void;
}

export function ContactInfoDrawer({
  open,
  onClose,
  profile,
  bio,
  online,
  muted,
  guardOn,
  onToggleMute,
  onToggleGuard,
  onClearChat,
  onRemoveContact,
  mediaMessages,
  fileMessages,
  linkMessages,
  onOpenLightbox,
}: Props) {
  const [tab, setTab] = useState<'media' | 'files' | 'links'>('media');
  if (!open) return null;

  const displayName = profile.display_name || profile.full_name || 'Averia User';

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(profile.averia_id);
      toast.success('Averia ID copied');
    } catch {
      toast.error('Could not copy');
    }
  };

  return (
    <div className="fixed inset-0 z-[150] flex justify-end bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <aside
        className="w-full max-w-sm h-full bg-[#0e1017] border-l border-white/10 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-14 shrink-0 px-4 border-b border-white/10 flex items-center justify-between">
          <h3 className="font-heading text-sm font-semibold">Contact info</h3>
          <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll p-4 space-y-5">
          {/* Profile Summary */}
          <div className="flex flex-col items-center text-center space-y-2 pt-2">
            <div className={online ? 'rounded-full ring-2 ring-emerald-400 p-0.5' : ''}>
              <UserAvatar url={profile.avatar_url} name={displayName} size="lg" />
            </div>
            <div>
              <p className="font-heading text-base font-bold">{displayName}</p>
              <p className="text-[11px] text-muted-foreground">{online ? 'Online' : 'Offline'}</p>
            </div>
            <button
              type="button"
              onClick={() => void copyId()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/15 border border-primary/30 text-[11px] font-mono text-primary hover:bg-primary/25 transition"
            >
              {profile.averia_id}
              <Copy className="h-3 w-3" />
            </button>
            {bio && <p className="text-xs text-muted-foreground max-w-xs leading-relaxed pt-1">{bio}</p>}
          </div>

          {/* Quick Toggles */}
          <div className="rounded-xl border border-white/10 bg-white/[0.03] divide-y divide-white/10">
            <div className="flex items-center justify-between px-3.5 py-2.5">
              <span className="text-xs flex items-center gap-2">
                {muted ? <BellOff className="h-4 w-4 text-muted-foreground" /> : <Bell className="h-4 w-4 text-cyan-300" />}
                Mute notifications
              </span>
              <Switch checked={muted} onCheckedChange={onToggleMute} />
            </div>
            <div className="flex items-center justify-between px-3.5 py-2.5">
              <span className="text-xs flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-cyan-300" />
                Security guard
              </span>
              <Switch checked={guardOn} onCheckedChange={onToggleGuard} />
            </div>
          </div>

          {/* Media / Files / Links Tabs */}
          <div className="space-y-3">
            <div className="flex gap-1 p-1 rounded-xl bg-white/[0.04]">
              {([
                ['media', 'Media', mediaMessages.length, ImageIcon],
                ['files', 'Files', fileMessages.length, FileText],
                ['links', 'Links', linkMessages.length, Link2],
              ] as const).map(([key, label, count, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-medium transition ${
                    tab === key ? 'bg-white text-black' : 'text-muted-foreground hover:text-white'
                  }`}
                >
                  <Icon className="h-3 w-3" /> {label} ({count})
                </button>
              ))}
            </div>

            {tab === 'media' && (
              mediaMessages.length > 0 ? (
                <div className="grid grid-cols-3 gap-1.5">
                  {mediaMessages.map((m) => (
                    <div key={m.id} className="rounded-lg overflow-hidden border border-white/10">
                      <ChatMedia path={m.media_url} kind={m.kind} onOpen={() => onOpenLightbox(m)} />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground text-center py-4">No shared media yet</p>
              )
            )}

            {tab === 'files' && (
              fileMessages.length > 0 ? (
                <div className="space-y-1.5">
                  {fileMessages.map((m) => (
                    <div key={m.id} className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 flex items-center gap-2 text-xs">
                      <FileText className="h-4 w-4 text-primary shrink-0" />
                      <span className="truncate">{m.metadata?.name || m.content || 'File'}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground text-center py-4">No shared files yet</p>
              )
            )}

            {tab === 'links' && (
              linkMessages.length > 0 ? (
                <div className="space-y-1.5">
                  {linkMessages.map((m) => {
                    const match = String(m.content || '').match(/https?:\/\/\S+/);
                    const href = match ? match[0] : '#';
                    return (
                      <a
                        key={m.id}
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        className="block rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-cyan-300 hover:bg-white/[0.07] truncate"
                      >
                        {href}
                      </a>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground text-center py-4">No shared links yet</p>
              )
            )}
          </div>

          {/* Danger Actions */}
          <div className="space-y-2 pt-2 border-t border-white/10">
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-start gap-2 text-xs"
              onClick={() => {
                onClearChat();
                onClose();
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear chat
            </Button>
            <Button
              variant="destructive"
              size="sm"
              className="w-full justify-start gap-2 text-xs"
              onClick={() => {
                onRemoveContact();
                onClose();
              }}
            >
              <UserX className="h-3.5 w-3.5" /> Remove contact
            </Button>
          </div>
        </div>
      </aside>
    </div>
  );
}

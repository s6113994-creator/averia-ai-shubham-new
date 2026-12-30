import { useState, useEffect } from 'react';
import {
  Users,
  Crown,
  UserPlus,
  UserMinus,
  Pencil,
  Check,
  LogOut,
  Search,
} from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { UserAvatar } from '@/components/UserAvatar';
import { supabase } from '@/integrations/supabase/client';
import type { ChatProfile } from '@/components/chat/NewChatModal';
import { toast } from 'sonner';

const sb = supabase as any;

export interface GroupMember {
  user_id: string;
  role: 'admin' | 'member';
  profile?: ChatProfile;
}

export interface GroupThreadInfo {
  id: string;
  group_name: string;
  group_avatar: string | null;
  created_by: string | null;
  members: GroupMember[];
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  group: GroupThreadInfo | null;
  currentUserId: string;
  onRenameGroup: (groupId: string, newName: string) => Promise<void>;
  onAddMember: (groupId: string, profile: ChatProfile) => Promise<void>;
  onRemoveMember: (groupId: string, memberUserId: string) => Promise<void>;
  onLeaveGroup: (groupId: string) => Promise<void>;
}

export function GroupInfoDrawer({
  open,
  onOpenChange,
  group,
  currentUserId,
  onRenameGroup,
  onAddMember,
  onRemoveMember,
  onLeaveGroup,
}: Props) {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ChatProfile[]>([]);

  useEffect(() => {
    if (group) setDraftName(group.group_name);
    setEditingName(false);
    setAdding(false);
    setQuery('');
    setResults([]);
  }, [group, open]);

  useEffect(() => {
    if (!adding || !query.trim()) {
      setResults([]);
      return;
    }
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const res = await sb.rpc('search_user_by_averia_id_or_username', { query: query.trim() });
        if (!res.error && Array.isArray(res.data) && alive) {
          const existing = new Set((group?.members ?? []).map((m) => m.user_id));
          setResults((res.data as ChatProfile[]).filter((p) => !existing.has(p.user_id)));
        }
      } catch {}
    }, 220);
    return () => { alive = false; clearTimeout(t); };
  }, [adding, query, group?.members]);

  if (!group) return null;

  const isAdmin =
    group.created_by === currentUserId ||
    group.members.some((m) => m.user_id === currentUserId && m.role === 'admin');

  const saveRename = async () => {
    const clean = draftName.trim();
    if (!clean) return;
    await onRenameGroup(group.id, clean);
    setEditingName(false);
    toast.success('Group name updated');
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-[330px] sm:w-[400px] z-[140] flex flex-col">
        <SheetHeader className="pb-4 border-b border-border/50">
          <SheetTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4 text-primary" /> Group Info
          </SheetTitle>
        </SheetHeader>

        <div className="flex flex-col items-center py-5 border-b border-border/40 gap-3">
          <UserAvatar url={group.group_avatar} name={group.group_name} size="lg" />
          {editingName ? (
            <div className="flex items-center gap-2 w-full max-w-[260px]">
              <Input
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void saveRename(); }}
                className="h-8 text-sm bg-secondary/40"
                autoFocus
              />
              <Button size="icon" className="h-8 w-8 shrink-0" onClick={() => void saveRename()}>
                <Check className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <h3 className="font-heading text-lg font-bold">{group.group_name}</h3>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setEditingName(true)}
                  className="text-muted-foreground hover:text-foreground p-1 rounded-full"
                  title="Edit group name"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {group.members.length} {group.members.length === 1 ? 'member' : 'members'}
          </p>
        </div>

        {/* Add Member Toggle */}
        <div className="py-3 border-b border-border/40 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Members</p>
            {isAdmin && (
              <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={() => setAdding((v) => !v)}>
                <UserPlus className="h-3.5 w-3.5" /> {adding ? 'Done' : 'Add'}
              </Button>
            )}
          </div>

          {adding && (
            <div className="space-y-1.5">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search AV-ID or @username…"
                  className="pl-8 h-8 text-xs bg-secondary/40"
                />
              </div>
              {results.map((p) => (
                <button
                  key={p.user_id}
                  type="button"
                  onClick={async () => {
                    await onAddMember(group.id, p);
                    setResults((r) => r.filter((x) => x.user_id !== p.user_id));
                    toast.success(`${p.display_name || p.full_name || 'User'} added`);
                  }}
                  className="w-full flex items-center gap-2 p-2 rounded-lg hover:bg-primary/10 text-left text-xs"
                >
                  <UserAvatar url={p.avatar_url} name={p.display_name || p.full_name || 'User'} size="sm" />
                  <span className="flex-1 truncate font-medium">{p.display_name || p.full_name || 'Averia User'}</span>
                  <UserPlus className="h-3.5 w-3.5 text-primary shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Member List */}
        <div className="flex-1 min-h-0 overflow-y-auto py-2 space-y-1 thin-scroll">
          {group.members.map((m) => {
            const name =
              m.user_id === currentUserId
                ? 'You'
                : m.profile?.display_name || m.profile?.full_name || 'Averia User';
            return (
              <div key={m.user_id} className="flex items-center gap-2.5 px-2 py-2 rounded-xl hover:bg-secondary/30">
                <UserAvatar url={m.profile?.avatar_url} name={name} size="sm" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold truncate flex items-center gap-1.5">
                    {name}
                    {m.role === 'admin' && (
                      <span className="inline-flex items-center gap-0.5 text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        <Crown className="h-2.5 w-2.5" /> Admin
                      </span>
                    )}
                  </p>
                  {m.profile?.averia_id && (
                    <p className="text-[10px] font-mono text-muted-foreground">{m.profile.averia_id}</p>
                  )}
                </div>
                {isAdmin && m.user_id !== currentUserId && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
                    title="Remove member"
                    onClick={() => void onRemoveMember(group.id, m.user_id)}
                  >
                    <UserMinus className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            );
          })}
        </div>

        <div className="pt-3 border-t border-border/40">
          <Button
            variant="destructive"
            className="w-full gap-2"
            onClick={async () => {
              await onLeaveGroup(group.id);
              onOpenChange(false);
            }}
          >
            <LogOut className="h-4 w-4" /> Leave Group
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

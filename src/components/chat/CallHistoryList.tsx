import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Phone,
  Video,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Loader2,
  Clock,
} from 'lucide-react';
import { UserAvatar } from '@/components/UserAvatar';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { isTableUnavailableForSession, markTableUnavailableIf404 } from '@/lib/supabaseTableGuard';
import type { ChatProfile } from '@/components/chat/NewChatModal';
import type { CallPeer } from '@/contexts/CallContext';

const sb = supabase as any;

export interface CallSessionRow {
  id: string;
  thread_id: string;
  caller_id: string;
  callee_id: string;
  call_type: 'audio' | 'video';
  status: 'ringing' | 'active' | 'ended' | 'declined' | 'missed';
  started_at?: string | null;
  ended_at?: string | null;
  created_at?: string | null;
}

type CallOutcome = 'incoming' | 'outgoing' | 'missed' | 'declined';

interface GroupedCall {
  key: string;
  peerId: string;
  peerName: string;
  peerAvatar: string | null;
  peerAveriaId: string | null;
  callType: 'audio' | 'video';
  outcome: CallOutcome;
  count: number;
  latestAt: string;
  latestThreadId: string;
  durationSec: number | null;
  isMissedIncoming: boolean;
}

interface Props {
  userId: string;
  knownProfiles: Record<string, ChatProfile>;
  onStartCall: (peer: CallPeer, callType: 'audio' | 'video', threadId: string) => Promise<void>;
  searchQuery?: string;
}

const PAGE_SIZE = 50;

function getTimestamp(row: CallSessionRow): string {
  return row.created_at || row.started_at || new Date().toISOString();
}

function getOutcome(row: CallSessionRow, userId: string): CallOutcome {
  const isOutgoing = row.caller_id === userId;
  if (isOutgoing) {
    return 'outgoing';
  }
  if (row.status === 'missed') return 'missed';
  if (row.status === 'declined') return 'declined';
  return 'incoming';
}

function formatCallTime(iso: string): string {
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  const m = Math.floor(diff / 60000);
  const h = Math.floor(diff / 3600000);
  const day = Math.floor(diff / 86400000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m}m ago`;
  if (h < 24) return `${h}h ago`;
  if (day < 7) return `${day}d ago`;
  return d.toLocaleDateString();
}

function formatDurationShort(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m <= 0) return `${s}s`;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function sameCalendarDay(a: string, b: string): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

function computeDuration(row: CallSessionRow): number | null {
  if (row.status !== 'ended' || !row.started_at || !row.ended_at) return null;
  const start = new Date(row.started_at).getTime();
  const end = new Date(row.ended_at).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return Math.round((end - start) / 1000);
}

export function CallHistoryList({ userId, knownProfiles, onStartCall, searchQuery = '' }: Props) {
  const [subFilter, setSubFilter] = useState<'all' | 'missed' | 'video'>('all');
  const [rows, setRows] = useState<CallSessionRow[]>([]);
  const [profiles, setProfiles] = useState<Record<string, ChatProfile>>(knownProfiles);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);

  // Merge newly hydrated profiles from parent Chat.tsx
  useEffect(() => {
    setProfiles((prev) => ({ ...knownProfiles, ...prev }));
  }, [knownProfiles]);

  const hydrateProfiles = useCallback(async (callRows: CallSessionRow[]) => {
    const ids = new Set<string>();
    callRows.forEach((r) => {
      if (r.caller_id && r.caller_id !== userId) ids.add(r.caller_id);
      if (r.callee_id && r.callee_id !== userId) ids.add(r.callee_id);
    });
    if (ids.size === 0) return;

    const idArr = Array.from(ids);
    try {
      const rpc = await sb.rpc('get_public_profiles', { user_ids: idArr });
      if (!rpc.error && Array.isArray(rpc.data) && rpc.data.length > 0) {
        setProfiles((prev) => ({
          ...prev,
          ...Object.fromEntries(rpc.data.map((p: ChatProfile) => [p.user_id, p])),
        }));
        return;
      }
    } catch {}

    try {
      const { data } = await sb
        .from('profiles')
        .select('user_id, full_name, display_name, username, avatar_url, averia_id')
        .in('user_id', idArr);
      if (Array.isArray(data) && data.length > 0) {
        setProfiles((prev) => ({
          ...prev,
          ...Object.fromEntries(data.map((p: ChatProfile) => [p.user_id, p])),
        }));
      }
    } catch {}
  }, [userId]);

  const fetchCalls = useCallback(async (currentLimit: number, isLoadMore = false) => {
    if (!userId || isTableUnavailableForSession('call_sessions')) {
      setRows([]);
      setLoading(false);
      setLoadingMore(false);
      return;
    }

    if (isLoadMore) setLoadingMore(true);
    else setLoading(true);

    try {
      const { data, error } = await sb
        .from('call_sessions')
        .select('*')
        .or(`caller_id.eq.${userId},callee_id.eq.${userId}`)
        .order('started_at', { ascending: false })
        .limit(currentLimit);

      if (error) {
        markTableUnavailableIf404('call_sessions', error);
        setRows([]);
        setHasMore(false);
        return;
      }

      const list = (data ?? []) as CallSessionRow[];
      setRows(list);
      setHasMore(list.length >= currentLimit);
      void hydrateProfiles(list);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [userId, hydrateProfiles]);

  useEffect(() => {
    void fetchCalls(limit, false);
  }, [fetchCalls, limit]);

  // Realtime sync on call_sessions so new calls or status changes appear instantly
  useEffect(() => {
    if (!userId || isTableUnavailableForSession('call_sessions')) return;

    const ch = supabase
      .channel(`call-history-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'call_sessions' },
        (payload: any) => {
          const row = (payload.new ?? payload.old) as CallSessionRow;
          if (!row) return;
          if (row.caller_id !== userId && row.callee_id !== userId) return;

          if (payload.eventType === 'DELETE') {
            setRows((prev) => prev.filter((r) => r.id !== row.id));
            return;
          }

          setRows((prev) => {
            const idx = prev.findIndex((r) => r.id === row.id);
            if (idx >= 0) {
              const copy = [...prev];
              copy[idx] = row;
              return copy;
            }
            return [row, ...prev];
          });
          void hydrateProfiles([row]);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, [userId, hydrateProfiles]);

  const groupedCalls: GroupedCall[] = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = rows.filter((row) => {
      const outcome = getOutcome(row, userId);
      if (subFilter === 'missed' && outcome !== 'missed' && outcome !== 'declined') return false;
      if (subFilter === 'video' && row.call_type !== 'video') return false;

      if (q) {
        const peerId = row.caller_id === userId ? row.callee_id : row.caller_id;
        const p = profiles[peerId];
        const name = (p?.display_name || p?.full_name || p?.username || '').toLowerCase();
        const avId = (p?.averia_id || '').toLowerCase();
        if (!name.includes(q) && !avId.includes(q)) return false;
      }
      return true;
    });

    // Ensure strict newest-first order before consecutive grouping
    const sorted = [...filtered].sort(
      (a, b) => new Date(getTimestamp(b)).getTime() - new Date(getTimestamp(a)).getTime()
    );

    const groups: GroupedCall[] = [];
    for (const row of sorted) {
      const peerId = row.caller_id === userId ? row.callee_id : row.caller_id;
      const outcome = getOutcome(row, userId);
      const ts = getTimestamp(row);
      const prev = groups[groups.length - 1];
      const p = profiles[peerId];
      const peerName = p?.display_name || p?.full_name || (p?.username ? `@${p.username}` : 'Averia User');

      if (
        prev &&
        prev.peerId === peerId &&
        prev.callType === row.call_type &&
        prev.outcome === outcome &&
        sameCalendarDay(prev.latestAt, ts)
      ) {
        prev.count += 1;
        if (prev.durationSec === null) {
          prev.durationSec = computeDuration(row);
        }
      } else {
        groups.push({
          key: `${row.id}-${peerId}`,
          peerId,
          peerName,
          peerAvatar: p?.avatar_url ?? null,
          peerAveriaId: p?.averia_id ?? null,
          callType: row.call_type === 'video' ? 'video' : 'audio',
          outcome,
          count: 1,
          latestAt: ts,
          latestThreadId: row.thread_id || [userId, peerId].sort().join(':'),
          durationSec: computeDuration(row),
          isMissedIncoming: outcome === 'missed' || outcome === 'declined',
        });
      }
    }

    return groups;
  }, [rows, profiles, userId, subFilter, searchQuery]);

  const renderDirection = (g: GroupedCall) => {
    const typeLabel = g.callType === 'video' ? 'Video' : 'Voice';
    if (g.outcome === 'missed') {
      return (
        <span className="inline-flex items-center gap-1 text-[#ef4444]">
          <PhoneMissed className="h-3 w-3 shrink-0" />
          <span>Missed · {typeLabel}</span>
        </span>
      );
    }
    if (g.outcome === 'declined') {
      return (
        <span className="inline-flex items-center gap-1 text-[#ef4444]">
          <PhoneMissed className="h-3 w-3 shrink-0" />
          <span>Declined · {typeLabel}</span>
        </span>
      );
    }
    if (g.outcome === 'outgoing') {
      return (
        <span className="inline-flex items-center gap-1 text-emerald-400">
          <PhoneOutgoing className="h-3 w-3 shrink-0" />
          <span>Outgoing · {typeLabel}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-cyan-400">
        <PhoneIncoming className="h-3 w-3 shrink-0" />
        <span>Incoming · {typeLabel}</span>
      </span>
    );
  };

  return (
    <div className="flex flex-col">
      {/* Compact Sub-Filters */}
      <div className="flex items-center gap-1.5 px-3 py-2 border-b border-white/[0.04]">
        {([
          ['all', 'All'],
          ['missed', 'Missed'],
          ['video', 'Video'],
        ] as const).map(([key, label]) => {
          const active = subFilter === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setSubFilter(key)}
              className={`h-6 px-2.5 rounded-full text-[11px] font-medium transition active:scale-95 ${
                active
                  ? 'bg-primary/20 text-primary border border-primary/40'
                  : 'bg-white/[0.04] text-zinc-400 hover:bg-white/[0.08] hover:text-white border border-transparent'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
        </div>
      ) : groupedCalls.length === 0 ? (
        <div className="text-center py-14 px-6">
          <Phone className="h-10 w-10 mx-auto mb-3 text-muted-foreground/40" />
          <p className="text-xs font-medium text-muted-foreground">No calls yet</p>
          <p className="text-[11px] text-muted-foreground/70 mt-1">
            {subFilter === 'missed'
              ? 'No missed or declined calls.'
              : subFilter === 'video'
                ? 'No video calls recorded yet.'
                : 'Start a voice or video call from any chat.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-white/[0.04]">
          {groupedCalls.map((g) => (
            <div
              key={g.key}
              className="flex items-center gap-2.5 px-3 py-2.5 hover:bg-white/[0.05] transition-colors"
            >
              <div className="shrink-0">
                <UserAvatar url={g.peerAvatar} name={g.peerName} size="sm" />
              </div>

              <div className="flex-1 min-w-0">
                <p
                  className="text-[13px] font-medium truncate"
                  style={g.isMissedIncoming ? { color: '#ef4444' } : undefined}
                >
                  {g.peerName}
                  {g.count > 1 && (
                    <span className="ml-1 font-normal opacity-90">({g.count})</span>
                  )}
                </p>
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground flex-wrap mt-0.5">
                  {renderDirection(g)}
                  <span>·</span>
                  <span>{formatCallTime(g.latestAt)}</span>
                  {g.durationSec !== null && (
                    <>
                      <span>·</span>
                      <span className="inline-flex items-center gap-0.5 font-mono text-[10px]">
                        <Clock className="h-2.5 w-2.5" />
                        {formatDurationShort(g.durationSec)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* 1-Tap Voice & Video Redial */}
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 rounded-full text-emerald-400 hover:bg-emerald-500/15"
                  title="Voice call"
                  aria-label={`Voice call ${g.peerName}`}
                  onClick={() =>
                    void onStartCall(
                      {
                        userId: g.peerId,
                        name: g.peerName,
                        avatar: g.peerAvatar,
                        averiaId: g.peerAveriaId,
                      },
                      'audio',
                      g.latestThreadId
                    )
                  }
                >
                  <Phone className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 rounded-full text-cyan-300 hover:bg-cyan-500/15"
                  title="Video call"
                  aria-label={`Video call ${g.peerName}`}
                  onClick={() =>
                    void onStartCall(
                      {
                        userId: g.peerId,
                        name: g.peerName,
                        avatar: g.peerAvatar,
                        averiaId: g.peerAveriaId,
                      },
                      'video',
                      g.latestThreadId
                    )
                  }
                >
                  <Video className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}

          {hasMore && (
            <div className="p-3 text-center">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loadingMore}
                onClick={() => setLimit((prev) => prev + PAGE_SIZE)}
                className="h-8 text-xs rounded-full"
              >
                {loadingMore ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
                Load more
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

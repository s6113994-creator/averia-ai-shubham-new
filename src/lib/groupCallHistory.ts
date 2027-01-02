export interface GroupCallHistoryRecord {
  id: string;
  threadId: string;
  groupId: string;
  groupName: string;
  callerId: string;
  callType: 'audio' | 'video';
  status: 'ringing' | 'active' | 'ended' | 'declined' | 'missed' | 'busy';
  direction: 'incoming' | 'outgoing';
  participantCount: number;
  participantIds: string[];
  startedAt: string;
  endedAt?: string | null;
  durationSec?: number | null;
}

const storageKey = (userId: string) => `averia_group_call_history_${userId}`;

export function loadGroupCallHistory(userId: string): GroupCallHistoryRecord[] {
  if (!userId || typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function upsertGroupCallHistory(userId: string, record: GroupCallHistoryRecord): void {
  if (!userId || !record.id || typeof window === 'undefined') return;
  try {
    const list = loadGroupCallHistory(userId);
    const idx = list.findIndex((r) => r.id === record.id);
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...record };
    } else {
      list.unshift(record);
    }
    localStorage.setItem(storageKey(userId), JSON.stringify(list.slice(0, 100)));
    window.dispatchEvent(new CustomEvent('averia:group-call-history-updated', { detail: { userId } }));
  } catch {}
}

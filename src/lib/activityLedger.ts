import { supabase } from '@/integrations/supabase/client';
import { isTableUnavailableForSession, markTableUnavailableIf404 } from '@/lib/supabaseTableGuard';

const sb = supabase as any;

export type ActivityCategory =
  | 'chat'
  | 'call'
  | 'scan'
  | 'upload'
  | 'trade'
  | 'ai_build'
  | 'security'
  | 'payment';

export type NotificationType =
  | 'message'
  | 'call'
  | 'request'
  | 'payment'
  | 'fact_check'
  | 'system'
  | 'reminder';

export async function logUserActivity(params: {
  userId: string;
  averiaId?: string | null;
  category: ActivityCategory;
  action: string;
  summary?: string;
  metadata?: Record<string, any>;
}): Promise<void> {
  if (!params.userId || isTableUnavailableForSession('user_activity_ledger')) return;
  try {
    const { error } = await sb.from('user_activity_ledger').insert({
      user_id: params.userId,
      averia_id: params.averiaId ?? null,
      category: params.category,
      action: params.action,
      summary: params.summary ?? null,
      metadata: params.metadata ?? {},
    });
    if (error) markTableUnavailableIf404('user_activity_ledger', error);
  } catch {
    // Graceful no-op before migration is applied
  }
}

export async function pushUserNotification(params: {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  actionUrl?: string;
  metadata?: Record<string, any>;
}): Promise<boolean> {
  if (!params.userId || isTableUnavailableForSession('notifications')) return false;
  try {
    const { error } = await sb.from('notifications').insert({
      user_id: params.userId,
      type: params.type,
      title: params.title,
      body: params.body,
      action_url: params.actionUrl ?? null,
      read: false,
      is_read: false,
      metadata: params.metadata ?? {},
      data: params.metadata ?? {},
    });
    if (error) {
      markTableUnavailableIf404('notifications', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function emitSmartChromeOverlay(active: boolean) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('averia:folder-drawer', { detail: { open: active } }));
}

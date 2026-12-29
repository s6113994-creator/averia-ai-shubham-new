import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell, Check, Crown, Newspaper, AlertTriangle, MessageSquare,
  Phone, UserPlus, ShieldCheck, AlarmClock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { isTableUnavailableForSession, markTableUnavailableIf404 } from '@/lib/supabaseTableGuard';
import { toast } from 'sonner';
import { motion, AnimatePresence } from 'framer-motion';

interface NotificationRow {
  id: string;
  title: string;
  body: string;
  type: string;
  action_url?: string | null;
  data?: unknown;
  metadata?: Record<string, any>;
  read?: boolean;
  is_read?: boolean;
  created_at: string;
}

const sb = supabase as any;

const isReadRow = (n: NotificationRow) => Boolean(n.is_read ?? n.read);

export function NotificationCenter() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!user || isTableUnavailableForSession('notifications')) return;

    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    void (async () => {
      const ok = await fetchNotifications();
      if (!ok || cancelled || isTableUnavailableForSession('notifications')) return;

      channel = supabase
        .channel(`notifications-${user.id}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'notifications',
            filter: `user_id=eq.${user.id}`,
          },
          (payload) => {
            const newNotification = payload.new as NotificationRow;
            setNotifications((prev) => [newNotification, ...prev]);
            setUnreadCount((prev) => prev + 1);
            toast(newNotification.title, {
              description: newNotification.body,
              action: {
                label: 'View',
                onClick: () => {
                  if (newNotification.action_url) {
                    navigate(newNotification.action_url);
                  } else {
                    setOpen(true);
                  }
                },
              },
            });
          }
        )
        .subscribe();
    })();

    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const fetchNotifications = async (): Promise<boolean> => {
    if (!user || isTableUnavailableForSession('notifications')) return false;

    const { data, error } = await sb
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      markTableUnavailableIf404('notifications', error);
      return false;
    }

    const rows = (data ?? []) as NotificationRow[];
    setNotifications(rows);
    setUnreadCount(rows.filter((n) => !isReadRow(n)).length);
    return true;
  };

  const markAsRead = async (n: NotificationRow) => {
    if (!isReadRow(n)) {
      const { error } = await sb
        .from('notifications')
        .update({ read: true, is_read: true })
        .eq('id', n.id);

      if (!error) {
        setNotifications((prev) =>
          prev.map((row) => (row.id === n.id ? { ...row, read: true, is_read: true } : row))
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
    }

    if (n.action_url) {
      setOpen(false);
      navigate(n.action_url);
    }
  };

  const markAllAsRead = async () => {
    const unreadIds = notifications.filter((n) => !isReadRow(n)).map((n) => n.id);
    if (unreadIds.length === 0) return;

    const { error } = await sb
      .from('notifications')
      .update({ read: true, is_read: true })
      .in('id', unreadIds);

    if (!error) {
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true, is_read: true })));
      setUnreadCount(0);
      toast.success('All notifications marked read');
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case 'payment':
      case 'payment_approved':
        return <Crown className="h-4 w-4 text-primary" />;
      case 'payment_rejected':
      case 'alert':
        return <AlertTriangle className="h-4 w-4 text-warning" />;
      case 'message':
        return <MessageSquare className="h-4 w-4 text-cyan-400" />;
      case 'call':
        return <Phone className="h-4 w-4 text-emerald-400" />;
      case 'request':
        return <UserPlus className="h-4 w-4 text-sky-400" />;
      case 'fact_check':
        return <ShieldCheck className="h-4 w-4 text-emerald-300" />;
      case 'reminder':
        return <AlarmClock className="h-4 w-4 text-amber-300" />;
      case 'breaking_news':
        return <Newspaper className="h-4 w-4 text-accent" />;
      default:
        return <Bell className="h-4 w-4 text-muted-foreground" />;
    }
  };

  const formatTime = (date: string) => {
    const now = new Date();
    const notifDate = new Date(date);
    const diffMs = now.getTime() - notifDate.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    return `${diffDays}d ago`;
  };

  if (!user) return null;

  return (
    <Sheet open={open} onOpenChange={(next) => { setOpen(next); if (next) void fetchNotifications(); }}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="relative h-9 w-9 rounded-full" aria-label="Notifications">
          <Bell className="h-[17px] w-[17px]" />
          <AnimatePresence>
            {unreadCount > 0 && (
              <motion.span
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0 }}
                className="absolute top-0.5 right-0.5 min-w-[16px] h-4 px-1 bg-destructive text-destructive-foreground text-[10px] rounded-full flex items-center justify-center font-semibold"
              >
                {unreadCount > 9 ? '9+' : unreadCount}
              </motion.span>
            )}
          </AnimatePresence>
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full sm:max-w-md z-[140]">
        <SheetHeader className="pb-4 border-b border-border">
          <div className="flex items-center justify-between pr-6">
            <SheetTitle className="font-heading flex items-center gap-2">
              Notifications
              {unreadCount > 0 && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-primary/15 text-primary">
                  {unreadCount} new
                </span>
              )}
            </SheetTitle>
            {unreadCount > 0 && (
              <Button variant="ghost" size="sm" onClick={markAllAsRead} className="h-8 text-xs">
                <Check className="h-3.5 w-3.5 mr-1" />
                Mark all read
              </Button>
            )}
          </div>
        </SheetHeader>

        <div className="mt-4 space-y-2 max-h-[calc(100vh-120px)] overflow-y-auto thin-scroll">
          {notifications.length === 0 ? (
            <div className="text-center py-14 text-muted-foreground">
              <Bell className="h-10 w-10 mx-auto mb-3 opacity-40" />
              <p className="text-sm font-medium">You&apos;re all caught up</p>
              <p className="text-xs opacity-75 mt-1">Messages, calls, fact-checks, reminders &amp; payments appear here.</p>
            </div>
          ) : (
            notifications.map((notification) => {
              const unread = !isReadRow(notification);
              return (
                <motion.button
                  key={notification.id}
                  type="button"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                    unread
                      ? 'bg-primary/5 border-primary/25 hover:bg-primary/10'
                      : 'bg-secondary/25 border-border/40 hover:bg-secondary/40'
                  }`}
                  onClick={() => void markAsRead(notification)}
                >
                  <div className="flex gap-3">
                    <div className="shrink-0 mt-0.5 h-8 w-8 rounded-full bg-background/70 border border-border/50 flex items-center justify-center">
                      {getIcon(notification.type)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-medium text-sm line-clamp-1">{notification.title}</h4>
                        {unread && <span className="w-2 h-2 rounded-full bg-primary shrink-0 mt-1.5" />}
                      </div>
                      <p className="text-muted-foreground text-xs line-clamp-2 mt-0.5 leading-relaxed">
                        {notification.body}
                      </p>
                      <p className="text-[11px] text-muted-foreground/75 mt-1.5">
                        {formatTime(notification.created_at)}
                      </p>
                    </div>
                  </div>
                </motion.button>
              );
            })
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

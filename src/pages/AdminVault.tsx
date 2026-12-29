import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Shield, Crown, Check, X, Clock, AlertTriangle, RefreshCw, Eye, User, Mail,
  MessageSquare, Inbox, Database, Download, Search, Activity, LayoutDashboard,
  Phone, FileText, Laptop, ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Layout } from '@/components/layout/Layout';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { exportVerifiedDatasetJsonl, getVerifiedDataset } from '@/lib/aegisDataFactory';
import { isTableUnavailableForSession, markTableUnavailableIf404 } from '@/lib/supabaseTableGuard';
import { pushUserNotification } from '@/lib/activityLedger';

const sb = supabase as any;

interface AIVerificationResult {
  verified: boolean;
  confidence: number;
  amount_detected?: string;
  utr_detected?: string;
  issues?: string[];
}

interface PaymentRequest {
  id: string;
  user_id: string;
  averia_id?: string | null;
  amount?: number;
  amount_inr?: number;
  utr_number: string;
  screenshot_url: string;
  status: 'pending' | 'approved' | 'rejected';
  ai_verification_result: AIVerificationResult | null;
  admin_notes: string | null;
  created_at: string;
  updated_at?: string;
  approved_at?: string | null;
  approved_by?: string | null;
  user_email?: string;
}

interface SupportMessage {
  id: string;
  user_id: string | null;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: string;
  created_at: string;
  responded_at: string | null;
  admin_response: string | null;
}

const ADMIN_EMAIL = 's6113994@gmail.com';

export default function AdminVault() {
  const { user, session, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [syncingNews, setSyncingNews] = useState(false);
  const [requests, setRequests] = useState<PaymentRequest[]>([]);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);
  const [supportMessages, setSupportMessages] = useState<SupportMessage[]>([]);
  const [selectedRequest, setSelectedRequest] = useState<PaymentRequest | null>(null);
  const [selectedMessage, setSelectedMessage] = useState<SupportMessage | null>(null);
  const [adminNotes, setAdminNotes] = useState('');
  const [adminResponse, setAdminResponse] = useState('');
  const [processing, setProcessing] = useState(false);
  const [showScreenshot, setShowScreenshot] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);

  // Dossier Lookup state
  const [dossierQuery, setDossierQuery] = useState('');
  const [dossierLoading, setDossierLoading] = useState(false);
  const [dossier, setDossier] = useState<any | null>(null);

  // System Health state
  const [health, setHealth] = useState<Record<string, 'ok' | 'missing'>>({});

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate('/auth');
      return;
    }
    if (user.email !== ADMIN_EMAIL) {
      toast.error('Access Denied: Super Admin only');
      navigate('/');
      return;
    }
    void checkAdminStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (!isAdmin) return;
    const paymentsChannel = supabase
      .channel('admin_payments')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_requests' }, () => {
        void fetchPaymentRequests();
      })
      .subscribe();

    const messagesChannel = supabase
      .channel('admin_messages')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages' }, () => {
        void fetchSupportMessages();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(paymentsChannel);
      supabase.removeChannel(messagesChannel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const checkAdminStatus = async () => {
    if (!user) return;
    try {
      const { data } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', user.id)
        .eq('role', 'admin')
        .maybeSingle();

      if (!data && user.email !== ADMIN_EMAIL) {
        toast.error('Access Denied: Admin only');
        navigate('/');
        return;
      }

      setIsAdmin(true);
      await Promise.all([fetchPaymentRequests(), fetchSupportMessages(), checkSystemHealth()]);
    } catch (error) {
      console.error('Admin check error:', error);
      navigate('/');
    } finally {
      setLoading(false);
    }
  };

  const checkSystemHealth = async () => {
    const tables = ['profiles', 'user_personal_chats', 'call_sessions', 'notifications', 'payment_requests', 'user_activity_ledger', 'user_devices', 'blocked_users'];
    const next: Record<string, 'ok' | 'missing'> = {};
    await Promise.all(
      tables.map(async (t) => {
        if (isTableUnavailableForSession(t)) {
          next[t] = 'missing';
          return;
        }
        const { error } = await sb.from(t).select('id').limit(1);
        if (error && markTableUnavailableIf404(t, error)) {
          next[t] = 'missing';
        } else {
          next[t] = error ? 'missing' : 'ok';
        }
      })
    );
    setHealth(next);
  };

  const fetchPaymentRequests = async () => {
    setPaymentsError(null);
    if (isTableUnavailableForSession('payment_requests')) {
      setRequests([]);
      setPendingCount(0);
      setPaymentsError('payment_requests table is awaiting migration.');
      return;
    }
    try {
      const { data, error } = await sb
        .from('payment_requests')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        if (markTableUnavailableIf404('payment_requests', error)) {
          setPaymentsError('Apply 20261229_averia_master_architecture.sql to activate live payment requests.');
        } else {
          setPaymentsError(error.message || 'Could not load payment requests.');
        }
        setRequests([]);
        setPendingCount(0);
        return;
      }

      const rows = (data || []) as PaymentRequest[];
      const requestsWithEmails = await Promise.all(
        rows.map(async (request) => {
          let emailLabel = request.averia_id || request.user_id.slice(0, 8);
          try {
            const { data: email } = await supabase.rpc('admin_get_user_email', { _user_id: request.user_id });
            if (email) emailLabel = String(email);
          } catch {}
          return {
            ...request,
            amount: Number(request.amount ?? request.amount_inr ?? 0),
            ai_verification_result: request.ai_verification_result as unknown as AIVerificationResult | null,
            user_email: emailLabel,
          };
        })
      );

      setRequests(requestsWithEmails);
      setPendingCount(requestsWithEmails.filter((r) => r.status === 'pending').length);
    } catch {
      setRequests([]);
      setPendingCount(0);
      setPaymentsError('No payment requests available right now.');
    }
  };

  const fetchSupportMessages = async () => {
    if (isTableUnavailableForSession('support_messages')) return;
    try {
      const { data, error } = await supabase
        .from('support_messages')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) {
        markTableUnavailableIf404('support_messages', error);
        return;
      }
      setSupportMessages(data || []);
      setUnreadMessages((data || []).filter((m) => m.status === 'unread').length);
    } catch {}
  };

  const lookupDossier = async () => {
    const q = dossierQuery.trim();
    if (!q) return;
    setDossierLoading(true);
    setDossier(null);
    try {
      const { data, error } = await sb.rpc('get_user_full_dossier', { target_averia_id: q });
      if (!error && data) {
        setDossier(data);
        setDossierLoading(false);
        return;
      }

      // Graceful fallback before master migration RPC is deployed
      const upper = q.toUpperCase();
      const { data: prof } = await sb
        .from('profiles')
        .select('*')
        .or(`averia_id.ilike.${upper},display_name.ilike.%${q}%,full_name.ilike.%${q}%`)
        .limit(1)
        .maybeSingle();

      if (!prof) {
        setDossier({ found: false, query: q });
      } else {
        const [{ data: scans }, { data: uploads }] = await Promise.all([
          supabase.from('scan_history').select('id, content_url, verdict, trust_score, created_at').eq('user_id', prof.user_id).order('created_at', { ascending: false }).limit(20),
          sb.from('user_data').select('id, title, media_type, category, confidence_score, created_at').eq('user_id', prof.user_id).order('created_at', { ascending: false }).limit(20),
        ]);
        setDossier({
          found: true,
          profile: prof,
          activity_ledger: [],
          recent_chats_count: 0,
          call_logs: [],
          contacts: [],
          uploads: uploads ?? [],
          scan_history: scans ?? [],
          saved_news: [],
          liked_news: [],
          payment_requests: [],
          active_devices: [],
        });
      }
    } catch {
      toast.error('Failed to look up user dossier');
    } finally {
      setDossierLoading(false);
    }
  };

  const handleApprove = async () => {
    if (!selectedRequest || !user) return;
    setProcessing(true);
    try {
      const { error: updateError } = await sb
        .from('payment_requests')
        .update({
          status: 'approved',
          admin_notes: adminNotes || null,
          reviewed_at: new Date().toISOString(),
          approved_at: new Date().toISOString(),
          approved_by: user.id,
        })
        .eq('id', selectedRequest.id);

      if (updateError) throw updateError;

      const { error: profileError } = await supabase
        .from('profiles')
        .update({ is_pro: true })
        .eq('user_id', selectedRequest.user_id);

      if (profileError) throw profileError;

      await pushUserNotification({
        userId: selectedRequest.user_id,
        type: 'payment',
        title: 'Welcome to Averia AI Pro!',
        body: 'Your payment has been approved. Pro features are now unlocked.',
        actionUrl: '/dashboard',
        metadata: { amount: selectedRequest.amount, utr_number: selectedRequest.utr_number },
      });

      toast.success('Payment approved & user notified');
      setSelectedRequest(null);
      setAdminNotes('');
      await fetchPaymentRequests();
    } catch (error) {
      console.error('Approve error:', error);
      toast.error('Failed to approve payment');
    } finally {
      setProcessing(false);
    }
  };

  const handleReject = async () => {
    if (!selectedRequest) return;
    setProcessing(true);
    try {
      const { error } = await sb
        .from('payment_requests')
        .update({
          status: 'rejected',
          admin_notes: adminNotes || 'Payment verification failed',
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', selectedRequest.id);

      if (error) throw error;

      await pushUserNotification({
        userId: selectedRequest.user_id,
        type: 'payment',
        title: 'Payment Not Verified',
        body: adminNotes || 'Your payment could not be verified. Please contact support.',
        actionUrl: '/pricing',
      });

      toast.success('Payment rejected & user notified');
      setSelectedRequest(null);
      setAdminNotes('');
      await fetchPaymentRequests();
    } catch (error) {
      console.error('Reject error:', error);
      toast.error('Failed to reject payment');
    } finally {
      setProcessing(false);
    }
  };

  const handleRespondToMessage = async () => {
    if (!selectedMessage || !adminResponse.trim()) return;
    setProcessing(true);
    try {
      const { error } = await supabase
        .from('support_messages')
        .update({
          status: 'responded',
          admin_response: adminResponse,
          responded_at: new Date().toISOString(),
        })
        .eq('id', selectedMessage.id);

      if (error) throw error;
      toast.success('Response saved');
      setSelectedMessage(null);
      setAdminResponse('');
      await fetchSupportMessages();
    } catch {
      toast.error('Failed to save response');
    } finally {
      setProcessing(false);
    }
  };

  const markMessageAsRead = async (message: SupportMessage) => {
    if (message.status === 'unread') {
      await supabase.from('support_messages').update({ status: 'read' }).eq('id', message.id);
      await fetchSupportMessages();
    }
    setSelectedMessage(message);
    setAdminResponse(message.admin_response || '');
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'approved':
      case 'responded': return 'text-success bg-success/10 border-success/30';
      case 'rejected': return 'text-destructive bg-destructive/10 border-destructive/30';
      case 'read': return 'text-muted-foreground bg-secondary/30 border-border';
      default: return 'text-warning bg-warning/10 border-warning/30';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'approved':
      case 'responded': return <Check className="h-3.5 w-3.5" />;
      case 'rejected': return <X className="h-3.5 w-3.5" />;
      default: return <Clock className="h-3.5 w-3.5" />;
    }
  };

  if (loading) {
    return (
      <Layout>
        <div className="min-h-[80vh] flex items-center justify-center">
          <RefreshCw className="h-8 w-8 animate-spin text-primary" />
        </div>
      </Layout>
    );
  }

  if (!isAdmin) {
    return (
      <Layout>
        <div className="min-h-[80vh] flex items-center justify-center">
          <div className="text-center">
            <Shield className="h-16 w-16 text-destructive mx-auto mb-4" />
            <h1 className="font-heading text-2xl font-bold mb-2">Access Denied</h1>
            <p className="text-muted-foreground">Restricted strictly to Super Admin ({ADMIN_EMAIL}).</p>
          </div>
        </div>
      </Layout>
    );
  }

  const verifiedDatasetCount = getVerifiedDataset().length;

  return (
    <Layout>
      <div className="container mx-auto px-4 py-6 sm:py-8">
        <div className="max-w-6xl mx-auto">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <div className="flex items-center gap-3 mb-1">
                <Shield className="h-7 w-7 text-primary" />
                <h1 className="font-heading text-3xl font-bold">
                  Admin <span className="gradient-text">Vault</span>
                </h1>
              </div>
              <p className="text-sm text-muted-foreground">Super Admin Command Center • {ADMIN_EMAIL}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={syncingNews}
                onClick={async () => {
                  setSyncingNews(true);
                  try {
                    const token = session?.access_token;
                    const res = await fetch('/api/cron/daily-news-sync', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                      },
                      body: JSON.stringify({ targetTotal: 400 }),
                    });
                    const rawText = await res.text();
                    let data: any = null;
                    try { data = rawText ? JSON.parse(rawText) : null; } catch {}
                    if (!res.ok || !data?.ok) {
                      toast.error(`Sync failed: ${data?.error || res.statusText}`);
                    } else {
                      toast.success(`Synced ${data.upsertedCount} verified items`);
                    }
                  } catch {
                    toast.error('Failed to trigger news sync');
                  } finally {
                    setSyncingNews(false);
                  }
                }}
                className="gap-2"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingNews ? 'animate-spin' : ''}`} />
                {syncingNews ? 'Syncing…' : 'Sync News'}
              </Button>
              <Button variant="outline" size="sm" onClick={() => { void fetchPaymentRequests(); void fetchSupportMessages(); void checkSystemHealth(); }}>
                <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Refresh
              </Button>
            </div>
          </div>

          {/* KPI Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
            {[
              { label: 'Pending Payments', value: requests.filter((r) => r.status === 'pending').length, color: 'text-warning' },
              { label: 'Approved Pro', value: requests.filter((r) => r.status === 'approved').length, color: 'text-success' },
              { label: 'Unread Support', value: unreadMessages, color: 'text-primary' },
              { label: 'Training Examples', value: verifiedDatasetCount, color: 'text-cyan-400' },
            ].map((stat) => (
              <div key={stat.label} className="glass-card rounded-xl p-4 sm:p-5">
                <p className="text-muted-foreground text-xs">{stat.label}</p>
                <p className={`font-heading text-2xl sm:text-3xl font-bold mt-1 ${stat.color}`}>{stat.value}</p>
              </div>
            ))}
          </div>

          {/* Clean Multi-Tab Architecture */}
          <Tabs defaultValue="overview" className="space-y-5">
            <TabsList className="glass-card flex flex-wrap h-auto gap-1 p-1">
              <TabsTrigger value="overview" className="gap-1.5 text-xs"><LayoutDashboard className="h-3.5 w-3.5" /> Overview</TabsTrigger>
              <TabsTrigger value="payments" className="gap-1.5 text-xs">
                <Crown className="h-3.5 w-3.5" /> Payment Requests
                {pendingCount > 0 && <span className="ml-1 px-1.5 py-0.5 rounded-full bg-warning/20 text-warning text-[10px]">{pendingCount}</span>}
              </TabsTrigger>
              <TabsTrigger value="dossier" className="gap-1.5 text-xs"><Search className="h-3.5 w-3.5" /> User Dossier</TabsTrigger>
              <TabsTrigger value="messages" className="gap-1.5 text-xs">
                <MessageSquare className="h-3.5 w-3.5" /> Support Messages
                {unreadMessages > 0 && <span className="ml-1 px-1.5 py-0.5 rounded-full bg-primary/20 text-primary text-[10px]">{unreadMessages}</span>}
              </TabsTrigger>
              <TabsTrigger value="factory" className="gap-1.5 text-xs"><Database className="h-3.5 w-3.5" /> AI &amp; Data Factory</TabsTrigger>
              <TabsTrigger value="health" className="gap-1.5 text-xs"><Activity className="h-3.5 w-3.5" /> System Health</TabsTrigger>
            </TabsList>

            {/* OVERVIEW */}
            <TabsContent value="overview">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="glass-card rounded-xl p-5 space-y-2">
                  <h3 className="font-heading font-semibold flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-emerald-400" /> Security Posture</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Zero-trust Row-Level Security (RLS) isolates user chats, call sessions, vault items, devices, and activity ledgers. Email addresses are stripped from public discovery RPCs.
                  </p>
                </div>
                <div className="glass-card rounded-xl p-5 space-y-2">
                  <h3 className="font-heading font-semibold flex items-center gap-2"><Database className="h-4 w-4 text-cyan-400" /> Aegis Data Factory (Moved Here)</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Verified training dataset exports are now restricted strictly to Super Admin inside the <strong>AI &amp; Data Factory</strong> tab.
                  </p>
                </div>
              </div>
            </TabsContent>

            {/* PAYMENTS */}
            <TabsContent value="payments">
              <div className="glass-card rounded-xl overflow-hidden">
                <div className="p-4 border-b border-border flex items-center justify-between">
                  <h2 className="font-heading font-semibold">Payment Requests</h2>
                  {paymentsError && (
                    <span className="text-xs text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5" /> {paymentsError}
                    </span>
                  )}
                </div>

                {requests.length === 0 ? (
                  <div className="p-12 text-center text-muted-foreground">
                    <Crown className="h-10 w-10 mx-auto mb-3 opacity-40" />
                    <p className="text-sm font-medium">No payment requests yet</p>
                    <p className="text-xs opacity-75 mt-1">Submitted UPI verification requests will appear here in real time.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {requests.map((request) => (
                      <motion.div key={request.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-4 hover:bg-secondary/30 transition-colors">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                              <User className="h-4 w-4 text-primary" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-medium text-sm truncate">{request.user_email}</p>
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border ${getStatusColor(request.status)}`}>
                                  {getStatusIcon(request.status)} {request.status}
                                </span>
                              </div>
                              <p className="text-xs text-muted-foreground">₹{request.amount} • UTR: {request.utr_number} • {new Date(request.created_at).toLocaleDateString()}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Button variant="outline" size="sm" onClick={() => { setSelectedRequest(request); setShowScreenshot(true); }}>
                              <Eye className="h-3.5 w-3.5 mr-1" /> View
                            </Button>
                            {request.status === 'pending' && (
                              <Button size="sm" onClick={() => { setSelectedRequest(request); setAdminNotes(''); }}>Review</Button>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>
            </TabsContent>

            {/* USER DOSSIER LOOKUP */}
            <TabsContent value="dossier">
              <div className="glass-card rounded-xl p-5 space-y-5">
                <div>
                  <h2 className="font-heading font-semibold text-lg">One-Click User Dossier</h2>
                  <p className="text-xs text-muted-foreground">Enter any <span className="font-mono text-primary">AV-XXXXXXXX</span> ID, <span className="font-mono text-primary">@username</span>, or email to pull a unified user report.</p>
                </div>
                <div className="flex gap-2 max-w-lg">
                  <Input
                    value={dossierQuery}
                    onChange={(e) => setDossierQuery(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') void lookupDossier(); }}
                    placeholder="AV-XXXXXXXX, @username, or email…"
                    className="bg-secondary/40 font-mono"
                  />
                  <Button onClick={() => void lookupDossier()} disabled={dossierLoading}>
                    {dossierLoading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4 mr-1.5" />}
                    Lookup
                  </Button>
                </div>

                {dossier && !dossier.found && (
                  <div className="rounded-xl border border-border/50 bg-secondary/20 p-6 text-center text-sm text-muted-foreground">
                    No user found matching &ldquo;{dossier.query}&rdquo;.
                  </div>
                )}

                {dossier && dossier.found && (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <p className="font-heading text-lg font-bold">{dossier.profile?.display_name || dossier.profile?.full_name || 'Unnamed User'}</p>
                        <p className="text-xs font-mono text-primary">{dossier.profile?.averia_id} {dossier.profile?.username ? `• @${dossier.profile.username}` : ''}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{dossier.profile?.email || 'Email hidden'} • Trust Score: {dossier.profile?.trust_score ?? 100}</p>
                      </div>
                      <span className={`text-xs px-3 py-1 rounded-full font-semibold ${dossier.profile?.is_pro ? 'bg-emerald-500/20 text-emerald-300' : 'bg-secondary text-muted-foreground'}`}>
                        {dossier.profile?.is_pro ? 'PRO MEMBER' : 'FREE TIER'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="rounded-xl border border-border/50 bg-secondary/20 p-3">
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1"><MessageSquare className="h-3 w-3" /> Chats</p>
                        <p className="font-heading text-xl font-bold">{dossier.recent_chats_count ?? 0}</p>
                      </div>
                      <div className="rounded-xl border border-border/50 bg-secondary/20 p-3">
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1"><Phone className="h-3 w-3" /> Call Logs</p>
                        <p className="font-heading text-xl font-bold">{(dossier.call_logs || []).length}</p>
                      </div>
                      <div className="rounded-xl border border-border/50 bg-secondary/20 p-3">
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1"><FileText className="h-3 w-3" /> Scans / Uploads</p>
                        <p className="font-heading text-xl font-bold">{(dossier.scan_history || []).length} / {(dossier.uploads || []).length}</p>
                      </div>
                      <div className="rounded-xl border border-border/50 bg-secondary/20 p-3">
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1"><Laptop className="h-3 w-3" /> Devices</p>
                        <p className="font-heading text-xl font-bold">{(dossier.active_devices || []).length}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="rounded-xl border border-border/50 bg-secondary/20 p-4">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">Activity Ledger</h4>
                        {(dossier.activity_ledger || []).length === 0 ? (
                          <p className="text-xs text-muted-foreground">No ledger entries recorded.</p>
                        ) : (
                          <div className="space-y-1.5 max-h-48 overflow-y-auto thin-scroll">
                            {dossier.activity_ledger.map((ev: any) => (
                              <div key={ev.id} className="text-xs flex justify-between gap-2">
                                <span className="truncate"><strong className="text-primary uppercase text-[10px] mr-1">{ev.category}</strong>{ev.summary || ev.action}</span>
                                <span className="text-muted-foreground shrink-0">{new Date(ev.created_at).toLocaleDateString()}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="rounded-xl border border-border/50 bg-secondary/20 p-4">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">Recent Scans</h4>
                        {(dossier.scan_history || []).length === 0 ? (
                          <p className="text-xs text-muted-foreground">No scans recorded.</p>
                        ) : (
                          <div className="space-y-1.5 max-h-48 overflow-y-auto thin-scroll">
                            {dossier.scan_history.map((s: any) => (
                              <div key={s.id} className="text-xs flex justify-between gap-2">
                                <span className="truncate">{s.verdict} ({s.trust_score}%) — {s.content_url}</span>
                                <span className="text-muted-foreground shrink-0">{new Date(s.created_at).toLocaleDateString()}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </TabsContent>

            {/* SUPPORT MESSAGES */}
            <TabsContent value="messages">
              <div className="glass-card rounded-xl overflow-hidden">
                <div className="p-4 border-b border-border">
                  <h2 className="font-heading font-semibold">Support Messages</h2>
                </div>
                {supportMessages.length === 0 ? (
                  <div className="p-12 text-center text-muted-foreground">
                    <Inbox className="h-10 w-10 mx-auto mb-3 opacity-40" />
                    <p className="text-sm">No support messages yet</p>
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {supportMessages.map((message) => (
                      <motion.div
                        key={message.id}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className={`p-4 hover:bg-secondary/30 transition-colors cursor-pointer ${message.status === 'unread' ? 'bg-primary/5' : ''}`}
                        onClick={() => void markMessageAsRead(message)}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                            <Mail className="h-4 w-4 text-primary" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="font-medium text-sm truncate">{message.name}</p>
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] border ${getStatusColor(message.status)}`}>{message.status}</span>
                            </div>
                            <p className="text-xs text-muted-foreground truncate">{message.subject}</p>
                            <p className="text-[11px] text-muted-foreground/80">{message.email} • {new Date(message.created_at).toLocaleDateString()}</p>
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>
            </TabsContent>

            {/* AI & DATA FACTORY (Moved from Settings) */}
            <TabsContent value="factory">
              <div className="glass-card rounded-xl p-6 space-y-4">
                <div>
                  <h2 className="font-heading text-xl font-bold flex items-center gap-2">
                    <Database className="h-5 w-5 text-primary" /> Aegis Developer &amp; Data Factory
                  </h2>
                  <p className="text-sm text-muted-foreground mt-1">
                    Restricted strictly to Super Admin. Manage and export verified datasets for fine-tuning and evaluation.
                  </p>
                </div>
                <div className="rounded-xl border border-border/50 bg-secondary/25 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 max-w-2xl">
                  <div>
                    <h4 className="font-semibold text-sm">Verified Training Dataset</h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {verifiedDatasetCount} verified example(s) available for LoRA/Modal fine-tuning.
                    </p>
                  </div>
                  <Button
                    type="button"
                    className="gap-2 shrink-0"
                    onClick={() => {
                      const count = exportVerifiedDatasetJsonl();
                      if (count > 0) {
                        toast.success(`Exported ${count} example(s) to aegis_verified_dataset.jsonl`);
                      } else {
                        toast.info('No verified examples saved yet. Build an app or like a response first.');
                      }
                    }}
                  >
                    <Download className="h-4 w-4" />
                    Export Training Data (.jsonl)
                  </Button>
                </div>
              </div>
            </TabsContent>

            {/* SYSTEM HEALTH */}
            <TabsContent value="health">
              <div className="glass-card rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-heading font-semibold text-lg">Supabase Schema Health</h2>
                    <p className="text-xs text-muted-foreground">Live table availability check for `20261229_averia_master_architecture.sql`.</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => void checkSystemHealth()}>Re-check</Button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {Object.entries(health).map(([tbl, status]) => (
                    <div key={tbl} className="rounded-lg border border-border/50 bg-secondary/20 px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono truncate">{tbl}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${status === 'ok' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
                        {status === 'ok' ? 'LIVE' : 'MIGRATE'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Screenshot Viewer */}
      <Dialog open={showScreenshot} onOpenChange={setShowScreenshot}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>Payment Screenshot</DialogTitle></DialogHeader>
          {selectedRequest && (
            <div className="space-y-4">
              {selectedRequest.screenshot_url ? (
                <img src={selectedRequest.screenshot_url} alt="Payment screenshot" className="w-full rounded-lg border border-border" />
              ) : (
                <p className="text-sm text-muted-foreground py-8 text-center">No screenshot attached.</p>
              )}
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div><p className="text-muted-foreground">Amount</p><p className="font-medium">₹{selectedRequest.amount}</p></div>
                <div><p className="text-muted-foreground">UTR</p><p className="font-mono">{selectedRequest.utr_number}</p></div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Review Dialog */}
      <Dialog open={!!selectedRequest && !showScreenshot} onOpenChange={(open) => !open && setSelectedRequest(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Review Payment Request</DialogTitle></DialogHeader>
          {selectedRequest && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="glass-card p-3 rounded-lg"><p className="text-xs text-muted-foreground">User</p><p className="font-medium truncate">{selectedRequest.user_email}</p></div>
                <div className="glass-card p-3 rounded-lg"><p className="text-xs text-muted-foreground">Amount</p><p className="font-heading font-bold">₹{selectedRequest.amount}</p></div>
                <div className="glass-card p-3 rounded-lg"><p className="text-xs text-muted-foreground">UTR</p><p className="font-mono">{selectedRequest.utr_number}</p></div>
                <div className="glass-card p-3 rounded-lg"><p className="text-xs text-muted-foreground">Date</p><p>{new Date(selectedRequest.created_at).toLocaleString()}</p></div>
              </div>
              <Button variant="outline" className="w-full" onClick={() => setShowScreenshot(true)}>
                <Eye className="h-4 w-4 mr-2" /> View Screenshot
              </Button>
              <div className="space-y-1.5">
                <Label>Admin Notes (optional)</Label>
                <Textarea value={adminNotes} onChange={(e) => setAdminNotes(e.target.value)} placeholder="Verification notes…" className="bg-secondary/30" />
              </div>
              <div className="flex gap-3">
                <Button variant="destructive" className="flex-1" onClick={() => void handleReject()} disabled={processing}><X className="h-4 w-4 mr-2" /> Reject</Button>
                <Button className="flex-1 glow-primary" onClick={() => void handleApprove()} disabled={processing}><Check className="h-4 w-4 mr-2" /> Approve &amp; Upgrade</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Support Message Dialog */}
      <Dialog open={!!selectedMessage} onOpenChange={(open) => !open && setSelectedMessage(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Support Message</DialogTitle></DialogHeader>
          {selectedMessage && (
            <div className="space-y-4">
              <div className="glass-card p-4 rounded-lg">
                <p className="font-medium">{selectedMessage.name} <span className="text-xs text-muted-foreground">({selectedMessage.email})</span></p>
                <p className="font-semibold text-sm mt-2">{selectedMessage.subject}</p>
                <p className="text-sm text-muted-foreground whitespace-pre-wrap mt-1">{selectedMessage.message}</p>
              </div>
              <div className="space-y-1.5">
                <Label>Admin Response</Label>
                <Textarea value={adminResponse} onChange={(e) => setAdminResponse(e.target.value)} rows={4} className="bg-secondary/30" />
              </div>
              <Button className="w-full" onClick={() => void handleRespondToMessage()} disabled={processing || !adminResponse.trim()}>
                <Check className="h-4 w-4 mr-2" /> Save Response
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Layout>
  );
}

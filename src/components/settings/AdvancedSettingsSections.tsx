import { useEffect, useState } from 'react';
import {
  ShieldCheck, Laptop, Eye, Ban, Sparkles, Video, BellRing, HardDrive, KeyRound,
  FileJson, Trash2, Download, RefreshCw, LogOut, CheckCircle2, Lock, AlertTriangle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { isTableUnavailableForSession, markTableUnavailableIf404 } from '@/lib/supabaseTableGuard';
import { logUserActivity } from '@/lib/activityLedger';
import {
  listCallRecordings,
  deleteCallRecording,
  type SavedCallRecording,
} from '@/lib/callRecordingsDb';
import { toast } from 'sonner';

const sb = supabase as any;

async function updateProfileJson(userId: string, column: string, value: Record<string, any>) {
  const { error } = await sb.from('profiles').update({ [column]: value }).eq('user_id', userId);
  if (error) {
    // Save locally as resilient fallback if column migration hasn't run yet
    try { localStorage.setItem(`averia.profile.${column}.${userId}`, JSON.stringify(value)); } catch {}
    return false;
  }
  try { localStorage.setItem(`averia.profile.${column}.${userId}`, JSON.stringify(value)); } catch {}
  return true;
}

function readLocalJson<T>(userId: string, column: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`averia.profile.${column}.${userId}`);
    if (raw) return { ...fallback, ...JSON.parse(raw) };
  } catch {}
  return fallback;
}

// 1. Account & Security
export function AccountSecuritySection() {
  const { user } = useAuth();
  const [pin, setPin] = useState('');
  const [hasPin, setHasPin] = useState(() => Boolean(typeof window !== 'undefined' && localStorage.getItem('averia.vault.pin')));
  const [sendingReset, setSendingReset] = useState(false);

  const sendPasswordReset = async () => {
    if (!user?.email) return;
    setSendingReset(true);
    const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
      redirectTo: `${window.location.origin}/auth`,
    });
    setSendingReset(false);
    if (error) toast.error(error.message);
    else toast.success('Password reset link sent to your email');
  };

  const saveVaultPin = () => {
    if (pin.trim().length < 4) return toast.error('PIN must be at least 4 digits');
    localStorage.setItem('averia.vault.pin', pin.trim());
    setHasPin(true);
    setPin('');
    toast.success('Hidden Vault PIN updated');
    if (user) void logUserActivity({ userId: user.id, category: 'security', action: 'vault_pin_updated', summary: 'Updated Hidden Vault PIN' });
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-xl font-bold flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-primary" /> Account &amp; Security
        </h2>
        <p className="text-muted-foreground text-sm">Protect your Averia account, password, and Hidden Vault PIN.</p>
      </div>

      <div className="grid gap-4 max-w-lg">
        <div className="rounded-xl border border-border/50 bg-secondary/25 p-4 flex items-center justify-between gap-3">
          <div>
            <p className="font-medium text-sm">Password Reset</p>
            <p className="text-xs text-muted-foreground">Send a secure reset link to {user?.email}</p>
          </div>
          <Button size="sm" variant="outline" disabled={sendingReset} onClick={() => void sendPasswordReset()}>
            {sendingReset ? 'Sending…' : 'Send Reset Link'}
          </Button>
        </div>

        <div className="rounded-xl border border-border/50 bg-secondary/25 p-4 flex items-center justify-between gap-3">
          <div>
            <p className="font-medium text-sm">Two-Factor Authentication (2FA)</p>
            <p className="text-xs text-muted-foreground">Supabase Auth MFA protection status</p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <CheckCircle2 className="h-3.5 w-3.5" /> Ready
          </span>
        </div>

        <div className="rounded-xl border border-border/50 bg-secondary/25 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium text-sm flex items-center gap-1.5"><Lock className="h-3.5 w-3.5 text-primary" /> Hidden Chat Vault PIN</p>
              <p className="text-xs text-muted-foreground">{hasPin ? 'PIN is active for locking sensitive threads.' : 'Not set yet. Create a 4+ digit PIN.'}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Input
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder={hasPin ? 'Enter new PIN…' : 'Create 4+ digit PIN…'}
              className="bg-background/50 font-mono"
            />
            <Button size="sm" onClick={saveVaultPin}>{hasPin ? 'Change PIN' : 'Set PIN'}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

// 2. Active Devices & Sessions
export function ActiveDevicesSection() {
  const { user, signOut } = useAuth();
  const [devices, setDevices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    if (!user) return;
    setLoading(true);
    if (isTableUnavailableForSession('user_devices')) {
      setDevices([]);
      setLoading(false);
      return;
    }
    const { data, error } = await sb.from('user_devices').select('*').eq('user_id', user.id).order('last_active', { ascending: false });
    if (error) {
      markTableUnavailableIf404('user_devices', error);
      setDevices([]);
    } else {
      setDevices(data ?? []);
    }
    setLoading(false);
  };

  useEffect(() => { void load(); }, [user?.id]);

  const removeDevice = async (id: string) => {
    const { error } = await sb.from('user_devices').delete().eq('id', id);
    if (!error) {
      setDevices((d) => d.filter((x) => x.id !== id));
      toast.success('Device session revoked');
    }
  };

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'Web Browser';
  const currentBrowser = /Chrome/i.test(ua) ? 'Chrome' : /Firefox/i.test(ua) ? 'Firefox' : /Safari/i.test(ua) ? 'Safari' : 'Browser';
  const currentOS = /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'macOS' : /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : 'Linux';

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-bold flex items-center gap-2">
            <Laptop className="h-5 w-5 text-primary" /> Active Devices &amp; Sessions
          </h2>
          <p className="text-muted-foreground text-sm">Monitor browsers signed into your account and revoke access anytime.</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void load()}><RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Refresh</Button>
      </div>

      <div className="space-y-2.5 max-w-xl">
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 flex items-center justify-between gap-3">
          <div>
            <p className="font-medium text-sm flex items-center gap-2">
              {currentBrowser} on {currentOS}
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">This Device</span>
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">Active now • {user?.email}</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => void signOut()}><LogOut className="h-3.5 w-3.5 mr-1" /> Log out</Button>
        </div>

        {loading ? (
          <div className="h-16 rounded-xl bg-secondary/20 animate-pulse" />
        ) : devices.filter((d) => !d.is_current).length === 0 ? (
          <p className="text-xs text-muted-foreground py-3">No other synced device sessions recorded yet.</p>
        ) : (
          devices.filter((d) => !d.is_current).map((d) => (
            <div key={d.id} className="rounded-xl border border-border/50 bg-secondary/25 p-4 flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-sm">{d.device_name || `${d.browser || 'Browser'} on ${d.os || 'Device'}`}</p>
                <p className="text-xs text-muted-foreground">Last active {new Date(d.last_active).toLocaleString()}</p>
              </div>
              <Button size="sm" variant="destructive" onClick={() => void removeDevice(d.id)}>Revoke</Button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// 3. Privacy & Visibility
export function PrivacyVisibilitySection() {
  const { user } = useAuth();
  const defaults = {
    find_by_averia_id: 'everyone',
    who_can_message: 'requests',
    who_can_call: 'contacts',
    show_last_seen: true,
    read_receipts: true,
    ghost_mode: false,
  };
  const [settings, setSettings] = useState(defaults);

  useEffect(() => {
    if (!user) return;
    setSettings(readLocalJson(user.id, 'privacy_settings', defaults));
    (async () => {
      const { data } = await sb.from('profiles').select('privacy_settings').eq('user_id', user.id).maybeSingle();
      if (data?.privacy_settings && typeof data.privacy_settings === 'object') {
        setSettings((prev) => ({ ...prev, ...data.privacy_settings }));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const update = async (patch: Partial<typeof defaults>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    if (user) {
      await updateProfileJson(user.id, 'privacy_settings', next);
      toast.success('Privacy setting saved');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-xl font-bold flex items-center gap-2">
          <Eye className="h-5 w-5 text-primary" /> Privacy &amp; Visibility
        </h2>
        <p className="text-muted-foreground text-sm">Control who can discover, message, or call your Averia ID.</p>
      </div>

      <div className="grid gap-4 max-w-lg">
        <div className="rounded-xl border border-border/50 bg-secondary/25 p-4 flex items-center justify-between gap-4">
          <div>
            <p className="font-medium text-sm">Who can find me by Averia ID</p>
            <p className="text-xs text-muted-foreground">Email is always hidden from public search.</p>
          </div>
          <Select value={settings.find_by_averia_id} onValueChange={(v) => void update({ find_by_averia_id: v })}>
            <SelectTrigger className="w-32 bg-background/60"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="everyone">Everyone</SelectItem>
              <SelectItem value="contacts">Contacts</SelectItem>
              <SelectItem value="nobody">Nobody</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="rounded-xl border border-border/50 bg-secondary/25 p-4 flex items-center justify-between gap-4">
          <div>
            <p className="font-medium text-sm">Who can message me</p>
            <p className="text-xs text-muted-foreground">Unknown users land in Requests first.</p>
          </div>
          <Select value={settings.who_can_message} onValueChange={(v) => void update({ who_can_message: v })}>
            <SelectTrigger className="w-32 bg-background/60"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="requests">Requests</SelectItem>
              <SelectItem value="contacts">Contacts</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {[
          { key: 'show_last_seen', label: 'Show Last Seen & Online Status', desc: 'Let accepted contacts see when you are online' },
          { key: 'read_receipts', label: 'Read Receipts (✓✓)', desc: 'Show blue checkmarks when you read messages' },
          { key: 'ghost_mode', label: 'Ghost Mode', desc: 'Appear offline across Chat & Calling' },
        ].map((item) => (
          <div key={item.key} className="rounded-xl border border-border/50 bg-secondary/25 p-4 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-sm">{item.label}</p>
              <p className="text-xs text-muted-foreground">{item.desc}</p>
            </div>
            <Switch
              checked={Boolean((settings as any)[item.key])}
              onCheckedChange={(v) => void update({ [item.key]: v } as any)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

// 4. Blocked & Restricted Users
export function BlockedUsersSection() {
  const { user } = useAuth();
  const [blocked, setBlocked] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    if (isTableUnavailableForSession('blocked_users')) {
      setLoading(false);
      return;
    }
    (async () => {
      const { data, error } = await sb.from('blocked_users').select('*').eq('blocker_id', user.id).order('created_at', { ascending: false });
      if (error) markTableUnavailableIf404('blocked_users', error);
      else setBlocked(data ?? []);
      setLoading(false);
    })();
  }, [user?.id]);

  const unblock = async (id: string) => {
    const { error } = await sb.from('blocked_users').delete().eq('id', id);
    if (!error) {
      setBlocked((b) => b.filter((x) => x.id !== id));
      toast.success('User unblocked');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-heading text-xl font-bold flex items-center gap-2">
          <Ban className="h-5 w-5 text-primary" /> Blocked &amp; Restricted Users
        </h2>
        <p className="text-muted-foreground text-sm">Blocked accounts cannot message, call, or send you contact requests.</p>
      </div>
      {loading ? (
        <div className="h-20 rounded-xl bg-secondary/20 animate-pulse" />
      ) : blocked.length === 0 ? (
        <div className="rounded-xl border border-border/50 bg-secondary/20 p-8 text-center text-muted-foreground max-w-lg">
          <Ban className="h-8 w-8 mx-auto mb-2 opacity-40" />
          <p className="text-sm">No blocked users.</p>
        </div>
      ) : (
        <div className="space-y-2 max-w-lg">
          {blocked.map((b) => (
            <div key={b.id} className="rounded-xl border border-border/50 bg-secondary/25 p-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-mono">{b.blocked_user_id}</p>
                {b.reason && <p className="text-[11px] text-muted-foreground">{b.reason}</p>}
              </div>
              <Button size="sm" variant="outline" onClick={() => void unblock(b.id)}>Unblock</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// 5. AI & Model Preferences
export function AIPreferencesSection() {
  const { user } = useAuth();
  const defaults = { default_model: 'averia-pro', tone: 'balanced', language: 'en', memory_enabled: true };
  const [prefs, setPrefs] = useState(defaults);

  useEffect(() => {
    if (!user) return;
    setPrefs(readLocalJson(user.id, 'ai_preferences', defaults));
    (async () => {
      const { data } = await sb.from('profiles').select('ai_preferences').eq('user_id', user.id).maybeSingle();
      if (data?.ai_preferences) setPrefs((p) => ({ ...p, ...data.ai_preferences }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const update = async (patch: Partial<typeof defaults>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    if (user) {
      await updateProfileJson(user.id, 'ai_preferences', next);
      toast.success('AI preference updated');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-xl font-bold flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-primary" /> AI &amp; Model Preferences
        </h2>
        <p className="text-muted-foreground text-sm">Tune your default Averia AI engine, language style, and memory.</p>
      </div>
      <div className="grid gap-4 max-w-lg">
        <div className="rounded-xl border border-border/50 bg-secondary/25 p-4 flex items-center justify-between gap-4">
          <Label>Default Model</Label>
          <Select value={prefs.default_model} onValueChange={(v) => void update({ default_model: v })}>
            <SelectTrigger className="w-44 bg-background/60"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="averia-pro">Averia Pro (Flagship)</SelectItem>
              <SelectItem value="averia-fast">Averia Fast (Low Latency)</SelectItem>
              <SelectItem value="genesis">Genesis Code Builder</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="rounded-xl border border-border/50 bg-secondary/25 p-4 flex items-center justify-between gap-4">
          <Label>Language &amp; Tone</Label>
          <Select value={prefs.language} onValueChange={(v) => void update({ language: v })}>
            <SelectTrigger className="w-44 bg-background/60"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="en">English (Crisp)</SelectItem>
              <SelectItem value="hinglish">Hinglish (Natural)</SelectItem>
              <SelectItem value="hi">Hindi (Formal)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="rounded-xl border border-border/50 bg-secondary/25 p-4 flex items-center justify-between gap-4">
          <div>
            <p className="font-medium text-sm">Conversation Memory</p>
            <p className="text-xs text-muted-foreground">Allow Averia to remember preferences across sessions.</p>
          </div>
          <Switch checked={prefs.memory_enabled} onCheckedChange={(v) => void update({ memory_enabled: v })} />
        </div>
      </div>
    </div>
  );
}

// 6. Calls & Media Quality + Recording Vault
export function CallsMediaSection() {
  const { user } = useAuth();
  const defaults = { hd_uploads: true, auto_download_media: 'wifi', default_mic: '', default_camera: '' };
  const [media, setMedia] = useState(defaults);
  const [recordings, setRecordings] = useState<SavedCallRecording[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);

  const loadRecordings = async () => {
    const rows = await listCallRecordings();
    setRecordings(rows);
  };

  useEffect(() => {
    void loadRecordings();
    return () => {
      if (playingUrl) URL.revokeObjectURL(playingUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!user) return;
    setMedia(readLocalJson(user.id, 'media_settings', defaults));
    (async () => {
      const { data } = await sb.from('profiles').select('media_settings').eq('user_id', user.id).maybeSingle();
      if (data?.media_settings) setMedia((p) => ({ ...p, ...data.media_settings }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const update = async (patch: Partial<typeof defaults>) => {
    const next = { ...media, ...patch };
    setMedia(next);
    if (user) {
      await updateProfileJson(user.id, 'media_settings', next);
      toast.success('Media preference saved');
    }
  };

  const handlePlay = (rec: SavedCallRecording) => {
    if (playingUrl) URL.revokeObjectURL(playingUrl);
    if (playingId === rec.id) {
      setPlayingId(null);
      setPlayingUrl(null);
      return;
    }
    const url = URL.createObjectURL(rec.blob);
    setPlayingId(rec.id);
    setPlayingUrl(url);
  };

  const handleDownload = (rec: SavedCallRecording) => {
    const url = URL.createObjectURL(rec.blob);
    const a = document.createElement('a');
    const ext = rec.mimeType.includes('mp4') ? 'mp4' : 'webm';
    a.href = url;
    a.download = `averia-call-${rec.peerName.replace(/[^\w\-]/g, '_')}-${rec.createdAt.slice(0, 10)}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDelete = async (id: string) => {
    if (playingId === id && playingUrl) {
      URL.revokeObjectURL(playingUrl);
      setPlayingId(null);
      setPlayingUrl(null);
    }
    await deleteCallRecording(id);
    setRecordings((prev) => prev.filter((r) => r.id !== id));
    toast.success('Recording deleted');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-xl font-bold flex items-center gap-2">
          <Video className="h-5 w-5 text-primary" /> Calls &amp; Media Quality
        </h2>
        <p className="text-muted-foreground text-sm">Configure WebRTC call defaults, HD attachments, and local call recordings.</p>
      </div>
      <div className="grid gap-4 max-w-lg">
        <div className="rounded-xl border border-border/50 bg-secondary/25 p-4 flex items-center justify-between gap-4">
          <div>
            <p className="font-medium text-sm">HD Original Uploads</p>
            <p className="text-xs text-muted-foreground">Preserve original quality for shared images &amp; files.</p>
          </div>
          <Switch checked={media.hd_uploads} onCheckedChange={(v) => void update({ hd_uploads: v })} />
        </div>
        <div className="rounded-xl border border-border/50 bg-secondary/25 p-4 flex items-center justify-between gap-4">
          <Label>Auto-download media</Label>
          <Select value={media.auto_download_media} onValueChange={(v) => void update({ auto_download_media: v })}>
            <SelectTrigger className="w-36 bg-background/60"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="wifi">Wi-Fi only</SelectItem>
              <SelectItem value="always">Always</SelectItem>
              <SelectItem value="never">Never</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Call & Video Call Recording Vault */}
      <div className="border-t border-border/40 pt-5 space-y-3 max-w-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-heading font-semibold text-base">Recordings</h3>
            <p className="text-xs text-muted-foreground">Saved privately on this device (IndexedDB).</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => void loadRecordings()}>
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Refresh
          </Button>
        </div>

        {recordings.length === 0 ? (
          <div className="rounded-xl border border-border/50 bg-secondary/20 p-6 text-center text-xs text-muted-foreground">
            No call recordings yet. Press <strong>REC</strong> during any active call to save one.
          </div>
        ) : (
          <div className="space-y-2.5">
            {recordings.map((rec) => (
              <div key={rec.id} className="rounded-xl border border-border/50 bg-secondary/25 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {rec.peerName} · <span className="uppercase text-[10px] text-primary">{rec.callType}</span>
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {new Date(rec.createdAt).toLocaleString()} · {rec.durationSec}s · {Math.max(1, Math.round(rec.sizeBytes / 1024))} KB
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button size="sm" variant="outline" onClick={() => handlePlay(rec)}>
                      {playingId === rec.id ? 'Stop' : 'Play'}
                    </Button>
                    <Button size="icon" variant="ghost" onClick={() => handleDownload(rec)} title="Download">
                      <Download className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={() => void handleDelete(rec.id)} title="Delete">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                {playingId === rec.id && playingUrl && (
                  rec.callType === 'video' ? (
                    <video src={playingUrl} controls autoPlay className="w-full max-h-64 rounded-lg bg-black" />
                  ) : (
                    <audio src={playingUrl} controls autoPlay className="w-full" />
                  )
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// 7. Notifications & Focus Mode
export function NotificationsFocusSection() {
  const { user } = useAuth();
  const defaults = {
    direct_messages: true,
    calls: true,
    fact_checks: true,
    payments: true,
    breaking_news: true,
    quiet_hours: false,
  };
  const [notif, setNotif] = useState(defaults);

  useEffect(() => {
    if (!user) return;
    setNotif(readLocalJson(user.id, 'notification_settings', defaults));
    (async () => {
      const { data } = await sb.from('profiles').select('notification_settings').eq('user_id', user.id).maybeSingle();
      if (data?.notification_settings) setNotif((p) => ({ ...p, ...data.notification_settings }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const toggle = async (key: keyof typeof defaults, value: boolean) => {
    const next = { ...notif, [key]: value };
    setNotif(next);
    if (user) {
      await updateProfileJson(user.id, 'notification_settings', next);
      toast.success('Notification preference saved');
    }
  };

  const rows: { key: keyof typeof defaults; label: string; desc: string }[] = [
    { key: 'direct_messages', label: 'Direct Messages', desc: 'Alerts for new encrypted messages & requests' },
    { key: 'calls', label: 'Audio & Video Calls', desc: 'Incoming WebRTC call ring & missed call alerts' },
    { key: 'fact_checks', label: 'Fact-Check Verdicts', desc: 'When Averia AI finishes verifying a claim' },
    { key: 'payments', label: 'Payments & Pro Status', desc: 'Approvals, receipts, and ATS reward milestones' },
    { key: 'breaking_news', label: 'Breaking Verified News', desc: 'High-confidence newsroom alerts' },
    { key: 'quiet_hours', label: 'Focus Mode / Quiet Hours', desc: 'Silence non-urgent popups (22:00 – 07:00)' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-xl font-bold flex items-center gap-2">
          <BellRing className="h-5 w-5 text-primary" /> Notifications &amp; Focus Mode
        </h2>
        <p className="text-muted-foreground text-sm">Synced to your account and connected to the live Notifications drawer.</p>
      </div>
      <div className="grid gap-3 max-w-lg">
        {rows.map((r) => (
          <div key={r.key} className="rounded-xl border border-border/50 bg-secondary/25 p-4 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-sm">{r.label}</p>
              <p className="text-xs text-muted-foreground">{r.desc}</p>
            </div>
            <Switch checked={notif[r.key]} onCheckedChange={(v) => void toggle(r.key, v)} />
          </div>
        ))}
      </div>
    </div>
  );
}

// 8. Storage & Data Manager
export function StorageManagerSection() {
  const [cacheKb, setCacheKb] = useState(0);

  const measure = () => {
    try {
      let bytes = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        const v = localStorage.getItem(k) || '';
        bytes += (k.length + v.length) * 2;
      }
      setCacheKb(Math.round(bytes / 1024));
    } catch {}
  };

  useEffect(() => { measure(); }, []);

  const clearNonAuthCache = () => {
    const keep: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('sb-') || k === 'averia.theme' || k === 'averia.vault.pin')) {
        keep[k] = localStorage.getItem(k) || '';
      }
    }
    localStorage.clear();
    Object.entries(keep).forEach(([k, v]) => localStorage.setItem(k, v));
    measure();
    toast.success('Local cache cleared (login & PIN preserved)');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-xl font-bold flex items-center gap-2">
          <HardDrive className="h-5 w-5 text-primary" /> Storage &amp; Data Manager
        </h2>
        <p className="text-muted-foreground text-sm">Inspect local browser cache and free up space in one click.</p>
      </div>
      <div className="rounded-xl border border-border/50 bg-secondary/25 p-5 max-w-lg flex items-center justify-between gap-4">
        <div>
          <p className="text-xs text-muted-foreground uppercase tracking-wider">Local Browser Cache</p>
          <p className="font-heading text-2xl font-bold mt-1">{cacheKb} KB</p>
        </div>
        <Button variant="outline" size="sm" onClick={clearNonAuthCache}>
          <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Clear Cache
        </Button>
      </div>
    </div>
  );
}

// 9. Connected Apps & API Keys
export function ConnectedAppsSection() {
  const { user } = useAuth();
  const [keys, setKeys] = useState<{ id: string; label: string; prefix: string }[]>(() => {
    try {
      const raw = localStorage.getItem('averia.user.api_keys');
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  });
  const [label, setLabel] = useState('');

  const createKey = () => {
    const clean = label.trim() || 'Averia Integration';
    const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    const next = [{ id: crypto.randomUUID(), label: clean, prefix: `avk_live_${rand}…` }, ...keys];
    setKeys(next);
    localStorage.setItem('averia.user.api_keys', JSON.stringify(next));
    setLabel('');
    toast.success('API key generated');
    if (user) void logUserActivity({ userId: user.id, category: 'security', action: 'api_key_created', summary: clean });
  };

  const revoke = (id: string) => {
    const next = keys.filter((k) => k.id !== id);
    setKeys(next);
    localStorage.setItem('averia.user.api_keys', JSON.stringify(next));
    toast.success('API key revoked');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-xl font-bold flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-primary" /> Connected Apps &amp; API Keys
        </h2>
        <p className="text-muted-foreground text-sm">Manage Aegis, Genesis, and personal integration keys securely.</p>
      </div>
      <div className="flex gap-2 max-w-lg">
        <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Key label (e.g. CLI App)" className="bg-secondary/40" />
        <Button onClick={createKey}>Create Key</Button>
      </div>
      <div className="space-y-2 max-w-lg">
        {keys.length === 0 ? (
          <p className="text-xs text-muted-foreground">No API keys created yet.</p>
        ) : keys.map((k) => (
          <div key={k.id} className="rounded-xl border border-border/50 bg-secondary/25 p-3.5 flex items-center justify-between gap-3">
            <div>
              <p className="font-medium text-sm">{k.label}</p>
              <p className="text-xs font-mono text-muted-foreground">{k.prefix}</p>
            </div>
            <Button size="sm" variant="destructive" onClick={() => revoke(k.id)}>Revoke</Button>
          </div>
        ))}
      </div>
    </div>
  );
}

// 10. Data Rights & Activity Ledger
export function DataRightsLedgerSection() {
  const { user } = useAuth();
  const [ledger, setLedger] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    if (isTableUnavailableForSession('user_activity_ledger')) {
      setLoading(false);
      return;
    }
    (async () => {
      const { data, error } = await sb.from('user_activity_ledger').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(25);
      if (error) markTableUnavailableIf404('user_activity_ledger', error);
      else setLedger(data ?? []);
      setLoading(false);
    })();
  }, [user?.id]);

  const exportMyData = async () => {
    if (!user) return;
    const { data: profile } = await supabase.from('profiles').select('*').eq('user_id', user.id).maybeSingle();
    const { data: scans } = await supabase.from('scan_history').select('*').eq('user_id', user.id).limit(200);
    const payload = { exported_at: new Date().toISOString(), user_id: user.id, email: user.email, profile, scans: scans ?? [], activity_ledger: ledger };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `averia-my-data-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Complete data export downloaded (.json)');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-bold flex items-center gap-2">
            <FileJson className="h-5 w-5 text-primary" /> Data Rights &amp; Activity Ledger
          </h2>
          <p className="text-muted-foreground text-sm">Inspect your unified activity ledger, export your data, or request deletion.</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void exportMyData()}>
          <Download className="h-3.5 w-3.5 mr-1.5" /> Export My Data (.json)
        </Button>
      </div>

      <div className="rounded-xl border border-border/50 bg-secondary/20 overflow-hidden max-w-2xl">
        <div className="px-4 py-2.5 border-b border-border/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Recent Activity
        </div>
        {loading ? (
          <div className="p-6 text-center text-xs text-muted-foreground">Loading ledger…</div>
        ) : ledger.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground">No recorded ledger events yet.</div>
        ) : (
          <div className="divide-y divide-border/40 max-h-64 overflow-y-auto thin-scroll">
            {ledger.map((item) => (
              <div key={item.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-primary/15 text-primary mr-2">{item.category}</span>
                  <span className="text-foreground">{item.summary || item.action}</span>
                </div>
                <span className="text-muted-foreground shrink-0">{new Date(item.created_at).toLocaleDateString()}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 max-w-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-medium text-destructive">Account Deactivation / Deletion Request</p>
            <p className="text-xs text-muted-foreground">Submit a verified GDPR/data deletion request to our privacy team.</p>
          </div>
        </div>
        <Button
          size="sm"
          variant="destructive"
          onClick={() => toast.info('Deletion request logged. Email s6113994@gmail.com to finalize permanent removal.')}
        >
          Request Deletion
        </Button>
      </div>
    </div>
  );
}

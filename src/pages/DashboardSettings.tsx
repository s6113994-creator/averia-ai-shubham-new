import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft, User, History, Bookmark, Heart, Clock, Sun, Moon, Rocket, Crown,
  LogOut, Newspaper, Zap, Fingerprint, Copy, Bell, Trash2, ExternalLink, Shield,
  Users, Play, FolderOpen, Scale, ShieldCheck, Laptop, Eye, Ban, Sparkles,
  Video, BellRing, HardDrive, KeyRound, FileJson, BadgeCheck,
} from 'lucide-react';
import { Layout } from '@/components/layout/Layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { WalletCard } from '@/components/WalletCard';
import { GetAndroidAppButton } from '@/components/GetAndroidAppButton';
import { AppUpdatesCard } from '@/components/settings/AppUpdatesCard';
import { ContactForm } from '@/components/ContactForm';
import { useScope } from '@/lib/scope';
import { lockPersonalVault } from '@/components/dashboard/TripleVault';
import { useUserNewsActivity, type NewsActivityItem } from '@/hooks/useUserNewsActivity';
import { UserUploadedContentGrid } from '@/components/dashboard/UserUploadedContentGrid';
import { formatNewsDate } from '@/lib/date';
import { applyTheme } from '@/lib/theme';
import {
  AccountSecuritySection,
  ActiveDevicesSection,
  PrivacyVisibilitySection,
  BlockedUsersSection,
  AIPreferencesSection,
  CallsMediaSection,
  NotificationsFocusSection,
  StorageManagerSection,
  ConnectedAppsSection,
  DataRightsLedgerSection,
} from '@/components/settings/AdvancedSettingsSections';

const LAUNCH_KEY = 'averia.defaultLaunch';
const THEME_KEY = 'averia.theme';
const sb = supabase as any;

type Section = { id: string; label: string; icon: any; group?: string; danger?: boolean };
const SECTIONS: Section[] = [
  { id: 'profile',      label: 'Profile',                   icon: User,        group: 'Identity' },
  { id: 'security',     label: 'Account & Security',        icon: ShieldCheck, group: 'Identity' },
  { id: 'devices',      label: 'Active Devices',            icon: Laptop,      group: 'Identity' },
  { id: 'privacy',      label: 'Privacy & Visibility',      icon: Eye,         group: 'Identity' },
  { id: 'blocked',      label: 'Blocked Users',             icon: Ban,         group: 'Identity' },

  { id: 'ai_prefs',     label: 'AI & Model Preferences',    icon: Sparkles,    group: 'Experience' },
  { id: 'calls_media',  label: 'Calls & Media Quality',     icon: Video,       group: 'Experience' },
  { id: 'notifs',       label: 'Notifications & Focus',     icon: BellRing,    group: 'Experience' },
  { id: 'theme',        label: 'Theme',                     icon: Sun,         group: 'Experience' },
  { id: 'launch',       label: 'Default Launch',            icon: Rocket,      group: 'Experience' },

  { id: 'your_content', label: 'Your Content',              icon: FolderOpen,  group: 'Activity' },
  { id: 'history',      label: 'Scan History',              icon: History,     group: 'Activity' },
  { id: 'liked',        label: 'Liked News',                icon: Heart,       group: 'Activity' },
  { id: 'saved',        label: 'Saved News',                icon: Bookmark,    group: 'Activity' },
  { id: 'watch',        label: 'Watch History',             icon: Clock,       group: 'Activity' },

  { id: 'storage',      label: 'Storage & Data',            icon: HardDrive,   group: 'System' },
  { id: 'api_keys',     label: 'Connected Apps & Keys',     icon: KeyRound,    group: 'System' },
  { id: 'data_rights',  label: 'Data Rights & Ledger',      icon: FileJson,    group: 'System' },
  { id: 'upgrade',      label: 'Upgrade',                   icon: Crown,       group: 'System' },
  { id: 'legal',        label: 'General & Legal',           icon: Scale,       group: 'System' },
  { id: 'signout',      label: 'Sign Out',                  icon: LogOut,      danger: true },
];

type SectionId = string;

export default function DashboardSettings() {
  const { user, loading: authLoading, signOut } = useAuth();
  const navigate = useNavigate();
  const scope = useScope();
  const [params, setParams] = useSearchParams();
  const rawSection = params.get('section');
  const initial = (rawSection === 'settings' ? 'legal' : rawSection) || 'profile';
  const [active, setActive] = useState<SectionId>(initial);
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(Boolean(rawSection));
  const { isSupported, isSubscribed, isLoading: pushLoading, subscribe, unsubscribe } = usePushNotifications();

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth');
  }, [user, authLoading, navigate]);

  const switchSection = (id: SectionId) => {
    setActive(id);
    setMobileDetailOpen(true);
    setParams({ section: id }, { replace: true });
  };

  if (!user) return null;

  const currentSection = SECTIONS.find((s) => s.id === active) ?? SECTIONS[0];

  return (
    <Layout>
      <div className="container mx-auto px-3 sm:px-4 pt-0 pb-5 sm:pb-8">
        <div className="w-full">
          <div className="flex flex-row items-center gap-3 mb-5 h-14 pl-12 md:pl-0">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                if (mobileDetailOpen && window.innerWidth < 768) {
                  setMobileDetailOpen(false);
                } else {
                  navigate('/dashboard');
                }
              }}
              className="rounded-full"
              aria-label="Back"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <h1 className="font-heading text-lg md:text-xl font-semibold leading-none whitespace-nowrap">
              {mobileDetailOpen ? (
                <span className="md:hidden">{currentSection.label}</span>
              ) : null}
              <span className={`gradient-text ${mobileDetailOpen ? 'hidden md:inline' : 'inline'}`}>Settings</span>
            </h1>
            {scope.isJoint && (
              <span className="ml-2 text-[10px] uppercase tracking-widest px-2 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-200 flex items-center gap-1">
                <Users className="h-3 w-3" /> Joint
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-4">
            {/* Clean Gemini-style vertical menu */}
            <nav className={`glass-card rounded-2xl p-2 h-fit md:sticky md:top-20 flex-col gap-0.5 ${mobileDetailOpen ? 'hidden md:flex' : 'flex'}`}>
              {SECTIONS.map((s, idx) => {
                const isActive = active === s.id;
                const prevGroup = idx > 0 ? SECTIONS[idx - 1].group : undefined;
                const showGroup = s.group && s.group !== prevGroup;
                return (
                  <div key={s.id}>
                    {showGroup && (
                      <p className="px-3 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                        {s.group}
                      </p>
                    )}
                    <button
                      type="button"
                      data-compact-pill
                      data-active={isActive && !s.danger ? 'true' : undefined}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => switchSection(s.id)}
                      className={`w-full text-left flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] whitespace-nowrap transition-all active:scale-[0.98] ${
                        isActive
                          ? s.danger
                            ? 'bg-destructive text-destructive-foreground font-semibold shadow-sm'
                            : '!bg-white !text-black font-semibold shadow-sm'
                          : s.danger
                            ? 'text-destructive/85 hover:bg-destructive/10 mt-2'
                            : 'text-zinc-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <s.icon className="h-4 w-4 shrink-0" /> {s.label}
                    </button>
                  </div>
                );
              })}
            </nav>

            {/* Right viewport */}
            <div className={`${mobileDetailOpen ? 'block' : 'hidden md:block'}`}>
              <AnimatePresence mode="wait">
                <motion.div
                  key={active}
                  initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18 }}
                  className="glass-card rounded-2xl p-5 sm:p-6 min-h-[400px]"
                >
                  {active === 'profile'      && <ProfileSection />}
                  {active === 'security'     && <AccountSecuritySection />}
                  {active === 'devices'      && <ActiveDevicesSection />}
                  {active === 'privacy'      && <PrivacyVisibilitySection />}
                  {active === 'blocked'      && <BlockedUsersSection />}
                  {active === 'ai_prefs'     && <AIPreferencesSection />}
                  {active === 'calls_media'  && <CallsMediaSection />}
                  {active === 'notifs'       && <NotificationsFocusSection />}
                  {active === 'storage'      && <StorageManagerSection />}
                  {active === 'api_keys'     && <ConnectedAppsSection />}
                  {active === 'data_rights'  && <DataRightsLedgerSection />}
                  {active === 'your_content' && <UserUploadedContentGrid />}
                  {active === 'history'      && <HistorySection />}
                  {active === 'liked'        && <NewsActivityListSection kind="liked" />}
                  {active === 'saved'        && <NewsActivityListSection kind="saved" />}
                  {active === 'watch'        && <NewsActivityListSection kind="watch" />}
                  {active === 'theme'        && <ThemeSection />}
                  {active === 'launch'       && <LaunchSection />}
                  {active === 'upgrade'      && <UpgradeSection />}
                  {active === 'legal' && (
                    <GeneralAndLegalSection
                      isSupported={isSupported}
                      isSubscribed={isSubscribed}
                      pushLoading={pushLoading}
                      subscribe={subscribe}
                      unsubscribe={unsubscribe}
                    />
                  )}
                  {active === 'signout' && (
                    <SignOutSection onSignOut={async () => { lockPersonalVault(); await signOut(); navigate('/'); }} />
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}

// ============ Profile Section (never stuck blank) ============
function ProfileSection() {
  const { user } = useAuth();
  const scope = useScope();
  const [profile, setProfile] = useState<{
    full_name: string | null;
    display_name: string | null;
    username: string | null;
    bio: string | null;
    averia_id: string | null;
    is_pro: boolean;
    avatar_url: string | null;
  } | null>(null);
  const [peer, setPeer] = useState<typeof profile>(null);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data } = await sb
        .from('profiles')
        .select('full_name, display_name, username, bio, averia_id, is_pro, avatar_url')
        .eq('user_id', user.id)
        .maybeSingle();

      const fallbackName =
        (user.user_metadata as any)?.full_name ||
        (user.user_metadata as any)?.name ||
        user.email?.split('@')[0] ||
        'Averia User';

      const makeLocalAveriaId = () => {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let id = 'AV-';
        for (let i = 0; i < 8; i++) {
          id += chars[Math.floor(Math.random() * chars.length)];
        }
        return id;
      };

      if (data) {
        let resolvedAveriaId = data.averia_id;
        if (!resolvedAveriaId || resolvedAveriaId === 'PENDING') {
          resolvedAveriaId = makeLocalAveriaId();
          await sb.from('profiles').update({ averia_id: resolvedAveriaId }).eq('user_id', user.id);
        }
        setProfile({ ...data, averia_id: resolvedAveriaId });
        setFullName(data.display_name || data.full_name || fallbackName);
        setUsername(data.username || '');
        setBio(data.bio || '');
      } else {
        const generatedId = makeLocalAveriaId();
        await sb.from('profiles').upsert({
          user_id: user.id,
          email: user.email,
          full_name: fallbackName,
          display_name: fallbackName,
          averia_id: generatedId,
        }, { onConflict: 'user_id' });
        setProfile({
          full_name: fallbackName,
          display_name: fallbackName,
          username: null,
          bio: null,
          averia_id: generatedId,
          is_pro: false,
          avatar_url: (user.user_metadata as any)?.avatar_url || null,
        });
        setFullName(fallbackName);
      }
    })();
  }, [user]);

  useEffect(() => {
    if (!scope.isJoint || !scope.peerId) { setPeer(null); return; }
    (async () => {
      const { data } = await sb
        .from('profiles')
        .select('full_name, display_name, averia_id, is_pro, avatar_url')
        .eq('user_id', scope.peerId)
        .maybeSingle();
      if (data) setPeer(data);
    })();
  }, [scope.isJoint, scope.peerId]);

  const updateProfile = async () => {
    if (!user) return;
    const name = fullName.trim();
    const cleanHandle = username.trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9_]/g, '').toLowerCase();
    if (name.length < 2 || name.length > 40) return toast.error('Name must be 2–40 characters');
    setSaving(true);
    const { error } = await sb
      .from('profiles')
      .update({
        display_name: name,
        full_name: name,
        username: cleanHandle || null,
        bio: bio.trim() || null,
      })
      .eq('user_id', user.id);
    setSaving(false);
    if (error) {
      toast.error(error.message || 'Failed to update profile');
    } else {
      toast.success('Profile saved');
      setUsername(cleanHandle);
      setProfile((p) => (p ? { ...p, display_name: name, full_name: name, username: cleanHandle || null, bio: bio.trim() || null } : p));
    }
  };

  const uploadAvatar = async (file: File) => {
    if (!user) return;
    if (file.size > 5 * 1024 * 1024) return toast.error('Max 5MB');
    if (!file.type.startsWith('image/')) return toast.error('Pick an image');
    setUploading(true);
    try {
      const ext = file.name.split('.').pop() || 'jpg';
      const path = `${user.id}/avatar-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('avatars').upload(path, file, { upsert: true, cacheControl: '3600' });
      if (upErr) { toast.error('Upload failed: ' + upErr.message); return; }
      const { data: signed } = await supabase.storage.from('avatars').createSignedUrl(path, 60 * 60 * 24 * 365 * 5);
      const url = signed?.signedUrl;
      if (!url) { toast.error('Could not sign URL'); return; }
      const { error: dbErr } = await supabase.from('profiles').update({ avatar_url: url }).eq('user_id', user.id);
      if (dbErr) { toast.error('Could not save'); return; }
      setProfile((p) => (p ? { ...p, avatar_url: url } : p));
      window.dispatchEvent(new CustomEvent('averia:avatar-changed', { detail: { url } }));
      toast.success('Profile photo updated');
    } finally { setUploading(false); }
  };

  const removeAvatar = async () => {
    if (!user) return;
    const { error } = await supabase.from('profiles').update({ avatar_url: null }).eq('user_id', user.id);
    if (error) { toast.error('Failed to remove photo'); return; }
    setProfile((p) => (p ? { ...p, avatar_url: null } : p));
    window.dispatchEvent(new CustomEvent('averia:avatar-changed', { detail: { url: null } }));
    toast.success('Profile photo removed');
  };

  if (!profile) return <div className="h-44 animate-pulse bg-secondary/20 rounded-xl" />;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-xl font-bold mb-1">Profile</h2>
        <p className="text-muted-foreground text-sm">Manage your permanent Averia identity and public handle.</p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="h-20 w-20 rounded-full ring-2 ring-primary/40 overflow-hidden bg-gradient-to-br from-primary to-fuchsia-600 flex items-center justify-center text-2xl font-bold text-primary-foreground shrink-0">
          {profile.avatar_url ? (
            <img src={profile.avatar_url} alt="Avatar" className="h-full w-full object-cover" />
          ) : (
            (fullName?.[0] || user!.email?.[0] || '?').toUpperCase()
          )}
        </div>
        <div className="space-y-2">
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadAvatar(f); e.target.value = ''; }} />
          <div className="flex gap-2">
            <Button size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? 'Uploading…' : profile.avatar_url ? 'Change photo' : 'Upload photo'}
            </Button>
            {profile.avatar_url && (
              <Button size="sm" variant="outline" onClick={() => void removeAvatar()}>
                Remove
              </Button>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">JPG/PNG up to 5MB. Syncs across Chat, Calling &amp; News.</p>
        </div>
      </div>

      <div className="grid gap-4 max-w-lg">
        <div className="space-y-1.5">
          <Label htmlFor="email" className="flex items-center gap-1.5">
            Email
            <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
              <BadgeCheck className="h-3 w-3" /> Verified
            </span>
          </Label>
          <Input id="email" value={user!.email || ''} disabled className="bg-secondary/50" />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="averiaId" className="flex items-center gap-1.5">
            <Fingerprint className="h-3.5 w-3.5 text-primary" /> Permanent Averia ID
          </Label>
          <div className="flex gap-2">
            <Input id="averiaId" value={profile.averia_id || ''} disabled className="bg-primary/5 border-primary/30 font-mono text-primary font-semibold" />
            <Button type="button" variant="outline" size="icon" onClick={() => { navigator.clipboard.writeText(profile.averia_id || ''); toast.success('Averia ID copied'); }}>
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">Immutable permanent ID used for secure Chat &amp; Calling discovery.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="fullName">Full Name</Label>
            <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your name" maxLength={40} className="bg-secondary/50" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="username">Username</Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">@</span>
              <Input id="username" value={username} onChange={(e) => setUsername(e.target.value.replace(/^@+/, ''))} placeholder="handle" maxLength={28} className="pl-7 bg-secondary/50 font-mono text-sm" />
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="bio">Bio</Label>
          <Textarea id="bio" value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Short bio visible to accepted contacts…" rows={3} maxLength={240} className="bg-secondary/50 resize-none" />
        </div>

        <Button onClick={() => void updateProfile()} disabled={saving} className="w-fit">
          {saving ? 'Saving…' : 'Save Changes'}
        </Button>
      </div>

      <WalletCard />
      <GetAndroidAppButton variant="card" />
      <AppUpdatesCard />

      {scope.isJoint && peer && (
        <div className="rounded-xl border border-amber-400/30 bg-amber-500/5 p-4 flex items-center gap-3">
          {peer.avatar_url ? (
            <img src={peer.avatar_url} className="h-12 w-12 rounded-full object-cover ring-2 ring-amber-400/40" alt="" />
          ) : (
            <div className="h-12 w-12 rounded-full bg-amber-500/20 ring-2 ring-amber-400/40 flex items-center justify-center font-bold text-amber-200">
              {(peer.display_name || peer.full_name || 'P')[0].toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-widest text-amber-200 flex items-center gap-1.5"><Users className="h-3 w-3" /> Partner Profile</p>
            <p className="font-heading font-semibold truncate">{peer.display_name || peer.full_name || 'Partner'}</p>
            <p className="text-xs font-mono text-primary mt-0.5">{peer.averia_id}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function HistorySection() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<any[] | null>(null);

  const reload = async () => {
    if (!user) return;
    const { data } = await supabase.from('scan_history').select('*').eq('user_id', user.id).order('created_at', { ascending: false });
    setItems(data || []);
  };

  useEffect(() => {
    void reload();
    const h = () => void reload();
    window.addEventListener('averia:scan-changed', h);
    return () => window.removeEventListener('averia:scan-changed', h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const remove = async (id: string) => {
    await supabase.from('scan_history').delete().eq('id', id);
    setItems((prev) => prev?.filter((i) => i.id !== id) ?? null);
  };

  const verdictColor = (v: string) => v === 'Real' ? 'text-success' : v === 'Fake' ? 'text-destructive' : v === 'Misleading' ? 'text-warning' : 'text-muted-foreground';

  return (
    <div>
      <div className="mb-4">
        <h2 className="font-heading text-xl font-bold">Fact-Check History</h2>
        <p className="text-muted-foreground text-sm">Your previous scans and their results</p>
      </div>
      {items === null ? <div className="text-center py-8 text-muted-foreground">Loading…</div>
        : items.length === 0 ? (
          <div className="text-center py-10">
            <Shield className="h-10 w-10 text-muted-foreground/50 mx-auto mb-3" />
            <p className="text-muted-foreground">No scans yet</p>
            <Button onClick={() => navigate('/scanner')} className="mt-3">Start Scanning</Button>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => (
              <div key={item.id} className="bg-secondary/30 rounded-lg p-3 flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className={`font-heading font-semibold ${verdictColor(item.verdict)}`}>{item.verdict}</span>
                    <span className="text-muted-foreground">•</span>
                    <span className="text-sm text-muted-foreground">{item.trust_score}% Trust</span>
                  </div>
                  <p className="text-sm text-muted-foreground truncate">{item.content_url}</p>
                  <p className="text-xs text-muted-foreground">{new Date(item.created_at).toLocaleDateString()}</p>
                </div>
                <Button variant="ghost" size="icon" onClick={() => void remove(item.id)} className="text-muted-foreground hover:text-destructive shrink-0">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
    </div>
  );
}

function NewsActivityListSection({ kind }: { kind: 'liked' | 'saved' | 'watch' }) {
  const navigate = useNavigate();
  const { likedItems, savedItems, watchHistory, loading, removeLiked, removeSaved, removeWatchItem, clearWatchHistory } = useUserNewsActivity();
  const items: NewsActivityItem[] = kind === 'liked' ? likedItems : kind === 'saved' ? savedItems : watchHistory;

  const meta =
    kind === 'liked'
      ? { title: 'Liked News', subtitle: 'Stories, reels, and videos you liked across Averia News.', emptyTitle: 'No liked news yet', emptyIcon: Heart }
      : kind === 'saved'
        ? { title: 'Saved News', subtitle: 'Articles, videos, and reels bookmarked for later.', emptyTitle: 'No saved articles', emptyIcon: Bookmark }
        : { title: 'Watch History', subtitle: 'Videos, reels, and stories you opened inside Averia News.', emptyTitle: 'Your watch history is empty', emptyIcon: Clock };

  const EmptyIcon = meta.emptyIcon;
  const handleRemove = (item: NewsActivityItem) => (kind === 'liked' ? removeLiked(item) : kind === 'saved' ? removeSaved(item) : removeWatchItem(item));

  return (
    <div>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-bold">{meta.title}</h2>
          <p className="text-muted-foreground text-sm">{meta.subtitle}</p>
        </div>
        {kind === 'watch' && items.length > 0 && (
          <Button variant="outline" size="sm" onClick={clearWatchHistory} className="shrink-0">Clear History</Button>
        )}
      </div>

      {loading && items.length === 0 ? (
        <div className="text-center py-8 text-muted-foreground">Loading…</div>
      ) : items.length === 0 ? (
        <div className="text-center py-10">
          <EmptyIcon className="h-10 w-10 text-muted-foreground/50 mx-auto mb-3" />
          <p className="text-muted-foreground">{meta.emptyTitle}</p>
          <Button onClick={() => navigate('/news')} className="mt-3">Browse News</Button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <div
              key={`${item.key}-${item.timestamp}`}
              role="button"
              tabIndex={0}
              onClick={() => navigate('/news', { state: { openArticle: item.article } })}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate('/news', { state: { openArticle: item.article } }); } }}
              className="w-full text-left bg-secondary/30 hover:bg-secondary/50 rounded-xl p-3 flex items-center gap-3 transition-colors cursor-pointer"
            >
              <div className="relative w-16 h-12 sm:w-20 sm:h-14 rounded-lg overflow-hidden bg-white/[0.06] shrink-0">
                {item.imageUrl ? (
                  <img src={item.imageUrl} alt="" className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).src = '/placeholder.svg'; }} />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-muted-foreground"><Play className="h-4 w-4" /></div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="font-heading font-semibold line-clamp-2 mb-0.5 text-sm leading-snug">{item.title}</h4>
                <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                  <span className="truncate max-w-[140px]">{item.source}</span>
                  <span>•</span>
                  <span>{formatNewsDate(item.timestamp)}</span>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                <Button variant="ghost" size="icon" onClick={() => { navigator.clipboard.writeText(item.url && item.url !== '#' ? item.url : window.location.href); toast.success('Link copied'); }} title="Copy link">
                  <ExternalLink className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" onClick={() => handleRemove(item)} className="text-muted-foreground hover:text-destructive" title="Remove">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ThemeSection() {
  const initial = (typeof window !== 'undefined' && (localStorage.getItem(THEME_KEY) as 'light' | 'dark' | null)) || 'dark';
  const [theme, setTheme] = useState<'light' | 'dark'>(initial);
  return (
    <div>
      <h2 className="font-heading text-xl font-bold mb-1">Theme</h2>
      <p className="text-muted-foreground text-sm mb-5">Switch the visual canvas across the entire app.</p>
      <div className="grid grid-cols-2 gap-3 max-w-md">
        {(['dark', 'light'] as const).map((m) => {
          const isActive = theme === m;
          return (
            <button key={m} type="button" data-compact-pill data-active={isActive ? 'true' : undefined} aria-pressed={isActive}
              onClick={() => { applyTheme(m); setTheme(m); toast.success(`${m === 'dark' ? 'Dark' : 'Light'} theme applied`); }}
              className={`rounded-2xl border p-5 text-left transition-all active:scale-95 ${isActive ? '!bg-white !text-black border-white shadow-md' : 'border-white/10 bg-secondary/20 hover:bg-secondary/40'}`}>
              {m === 'dark' ? <Moon className={`h-5 w-5 mb-2 ${isActive ? 'text-black' : 'text-primary'}`} /> : <Sun className={`h-5 w-5 mb-2 ${isActive ? 'text-black' : 'text-amber-400'}`} />}
              <p className="font-heading font-bold capitalize">{m}</p>
              <p className={`text-xs mt-0.5 ${isActive ? 'text-black/70' : 'text-muted-foreground'}`}>{m === 'dark' ? 'Deep space ambient' : 'High-clarity light'}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function LaunchSection() {
  const initial = (typeof window !== 'undefined' && localStorage.getItem(LAUNCH_KEY)) || 'default';
  const [v, setV] = useState(initial);
  const update = (val: string) => {
    setV(val);
    try { if (val === 'default') localStorage.removeItem(LAUNCH_KEY); else localStorage.setItem(LAUNCH_KEY, val); } catch {}
    toast.success('Default launch updated');
  };
  return (
    <div>
      <h2 className="font-heading text-xl font-bold mb-1">Default Launch</h2>
      <p className="text-muted-foreground text-sm mb-5">Which screen opens when you sign in.</p>
      <div className="grid gap-3 max-w-md">
        {[
          { id: 'default', label: 'Real News (default)', icon: Newspaper },
          { id: 'averia-ai', label: 'Averia Agentic AI', icon: Zap },
          { id: 'news', label: 'Real News Section', icon: Newspaper },
        ].map((o) => {
          const isActive = v === o.id;
          return (
            <button key={o.id} type="button" data-compact-pill data-active={isActive ? 'true' : undefined} aria-pressed={isActive}
              onClick={() => update(o.id)}
              className={`flex items-center gap-3 rounded-xl border p-4 text-left transition-all active:scale-95 ${isActive ? '!bg-white !text-black border-white shadow-md' : 'border-white/10 bg-secondary/20 hover:bg-secondary/40'}`}>
              <o.icon className={`h-5 w-5 ${isActive ? 'text-black' : 'text-primary'}`} />
              <span className="font-semibold">{o.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function UpgradeSection() {
  const navigate = useNavigate();
  return (
    <div>
      <h2 className="font-heading text-xl font-bold mb-1">Upgrade to Pro</h2>
      <p className="text-muted-foreground text-sm mb-5">Unlimited scans, deepfake detection, ad-free experience.</p>
      <div className="bg-primary/10 border border-primary/20 rounded-xl p-5 max-w-md">
        <Crown className="h-8 w-8 text-primary mb-3" />
        <p className="font-heading text-2xl font-bold mb-1">₹499 <span className="text-xs font-normal text-muted-foreground">one-time</span></p>
        <p className="text-sm text-muted-foreground mb-4">Tip: hit 500 ATS from Public uploads to unlock Pro free!</p>
        <Button onClick={() => navigate('/pricing')}>View Plans</Button>
      </div>
    </div>
  );
}

function GeneralAndLegalSection({ isSupported, isSubscribed, pushLoading, subscribe, unsubscribe }: any) {
  const navigate = useNavigate();
  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-xl font-bold mb-1">General &amp; Legal</h2>
        <p className="text-muted-foreground text-sm mb-4">Browser push settings, policies &amp; direct support.</p>
        {isSupported && (
          <div className="bg-secondary/30 border border-border/50 rounded-xl p-5 flex items-center justify-between max-w-md">
            <div className="flex items-center gap-3">
              <Bell className="h-5 w-5 text-primary" />
              <div>
                <h4 className="font-medium">Browser Push Alerts</h4>
                <p className="text-sm text-muted-foreground">Alerts for payments and breaking news</p>
              </div>
            </div>
            <Switch checked={isSubscribed} onCheckedChange={() => (isSubscribed ? unsubscribe() : subscribe())} disabled={pushLoading} />
          </div>
        )}
      </div>

      <div className="border-t border-border/40 pt-5 space-y-4">
        <h3 className="font-heading font-semibold text-base">Quick Navigation</h3>
        <div className="flex flex-wrap gap-2">
          {[
            { label: 'Real News', path: '/news' },
            { label: 'Fact Scanner', path: '/scanner' },
            { label: 'AI Detector', path: '/detector' },
            { label: 'Debunked Repository', path: '/debunked' },
            { label: 'Pricing', path: '/pricing' },
          ].map((item) => (
            <Button key={item.path} variant="outline" size="sm" onClick={() => navigate(item.path)}>
              {item.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="border-t border-border/40 pt-5 space-y-3">
        <h3 className="font-heading font-semibold text-base">Support &amp; Legal</h3>
        <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
          <a href="mailto:s6113994@gmail.com" className="hover:text-foreground transition-colors">Support Email</a>
          <span>•</span>
          <a href="#privacy-policy" onClick={(e) => { e.preventDefault(); toast.info('Privacy Policy: Averia AI stores only verified session and saved preferences.'); }} className="hover:text-foreground transition-colors">Privacy Policy</a>
          <span>•</span>
          <a href="#terms-of-service" onClick={(e) => { e.preventDefault(); toast.info('Terms of Service: Automated verification scores assist editorial judgment.'); }} className="hover:text-foreground transition-colors">Terms of Service</a>
          <span>•</span>
          <a href="#cookie-policy" onClick={(e) => { e.preventDefault(); toast.info('Cookie Policy: Local session tokens are used solely for authentication.'); }} className="hover:text-foreground transition-colors">Cookie Policy</a>
        </div>
        <div className="pt-2">
          <ContactForm />
        </div>
      </div>
    </div>
  );
}

function SignOutSection({ onSignOut }: { onSignOut: () => void }) {
  return (
    <div>
      <h2 className="font-heading text-xl font-bold mb-1 text-destructive">Sign Out</h2>
      <p className="text-muted-foreground text-sm mb-5">End your session on this device.</p>
      <Button variant="destructive" onClick={onSignOut}><LogOut className="h-4 w-4 mr-2" /> Sign Out Now</Button>
    </div>
  );
}

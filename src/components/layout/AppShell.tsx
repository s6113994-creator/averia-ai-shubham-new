import { useState, useEffect, useRef, ReactNode } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import type { User } from '@supabase/supabase-js';
import {
  Plus, Search, Image as ImageIcon, TrendingUp, MessageSquare, Globe,
  MoreVertical, Copy, Bookmark, LogOut, Crown, PanelLeftClose, PanelLeft, FolderOpen,
  Settings, Pin, PinOff, Pencil, Trash2, X,
} from 'lucide-react';
import { AveriaLogo } from '@/components/AveriaLogo';
import { UserAvatar } from '@/components/UserAvatar';
import { useAuth } from '@/hooks/useAuth';
import { useIsMobile } from '@/hooks/use-mobile';
import { useSmartChrome } from '@/hooks/useSmartChrome';
import { supabase } from '@/integrations/supabase/client';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { NotificationCenter } from '@/components/NotificationCenter';
import { useScope } from '@/lib/scope';
import {
  loadScopedProjects,
  getPinnedConvIds,
  togglePinnedConvId,
  renameScopedConversation,
  deleteScopedConversation,
} from '@/lib/averiaChat';


interface Conv { id: string; title: string; updated_at: string; }
interface Proj { id: string; title: string; created_at: string; metadata: any; }

const VELO_KEY = 'averia.model.velo';
const ENGINE_KEY = 'averia.model.active';

export function AppShell({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  if (!user) return <>{children}</>;
  return <AuthenticatedAppShell user={user} signOut={signOut}>{children}</AuthenticatedAppShell>;
}

function AuthenticatedAppShell({ children, user, signOut }: { children: ReactNode; user: User; signOut: () => Promise<void> }) {
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useIsMobile();
  const scope = useScope();
  const profileContext: 'personal' | 'joint' = scope.isJoint ? 'joint' : 'personal';

  const [open, setOpen] = useState(!isMobile);
  useEffect(() => { setOpen(!isMobile); }, [isMobile]);

  useEffect(() => {
    const collapse = () => setOpen(false);
    window.addEventListener('averia:collapse-sidebar', collapse);
    return () => window.removeEventListener('averia:collapse-sidebar', collapse);
  }, []);

  const [chatSearch, setChatSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [previewFocused, setPreviewFocused] = useState(false);
  const [folderDrawerOpen, setFolderDrawerOpen] = useState(false);

  useEffect(() => {
    const onPreviewFocus = (e: Event) => {
      const active = Boolean((e as CustomEvent<{ active?: boolean }>)?.detail?.active);
      setPreviewFocused(active);
    };
    const onFolderDrawer = (e: Event) => {
      const active = Boolean((e as CustomEvent<{ open?: boolean }>)?.detail?.open);
      setFolderDrawerOpen(active);
    };
    window.addEventListener('averia:preview-focus', onPreviewFocus as EventListener);
    window.addEventListener('averia:folder-drawer', onFolderDrawer as EventListener);
    return () => {
      window.removeEventListener('averia:preview-focus', onPreviewFocus as EventListener);
      window.removeEventListener('averia:folder-drawer', onFolderDrawer as EventListener);
    };
  }, []);

  const smartFloatingTrigger = useSmartChrome({
    enabled: isMobile && previewFocused && !open,
    edgeThresholdPx: 28,
    autoHideDelayMs: 2600,
  });
  const [convs, setConvs] = useState<Conv[]>([]);
  const [projects, setProjects] = useState<Proj[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [highlightConv, setHighlightConv] = useState<Conv | null>(null);
  const [highlightText, setHighlightText] = useState<string>('');
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [renameConv, setRenameConv] = useState<Conv | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const refreshConvs = async () => {
    if (!user) return;
    // Strict profile-context isolation: joint scope loads shared_ai_conversations
    // for the active workspace only; personal scope loads the caller's own ai_conversations only.
    if (profileContext === 'joint' && scope.workspaceId) {
      const { data } = await supabase
        .from('shared_ai_conversations')
        .select('id, title, updated_at')
        .eq('workspace_id', scope.workspaceId)
        .order('updated_at', { ascending: false })
        .limit(30);
      setConvs((data as any) || []);
    } else {
      const { data } = await supabase
        .from('ai_conversations')
        .select('id, title, updated_at')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false })
        .limit(30);
      setConvs((data as any) || []);
    }
  };
  const refreshProjects = async () => {
    if (!user) return;
    // Feed / project partitioning by environment_context tag via shared loader.
    const loaded = await loadScopedProjects({
      userId: user.id,
      environment: profileContext,
    });
    setProjects(loaded.slice(0, 40) as any);
  };
  useEffect(() => {
    // Cleanup on profile switch — wipe residual state instantly then refetch clean.
    setConvs([]);
    setProjects([]);
    setActiveConvId(null);
    setPinnedIds(getPinnedConvIds(user?.id, profileContext));
    refreshConvs(); refreshProjects();
    const onChange = () => {
      setPinnedIds(getPinnedConvIds(user?.id, profileContext));
      refreshConvs();
      refreshProjects();
    };
    const onActive = (e: any) => setActiveConvId(e?.detail?.id ?? null);
    const onActiveProj = (e: any) => setActiveProjectId(e?.detail?.id ?? null);
    window.addEventListener('averia:vault-changed', onChange);
    window.addEventListener('averia:conv-changed', onChange);
    window.addEventListener('averia:active-conv', onActive as any);
    window.addEventListener('averia:active-project', onActiveProj as any);
    return () => {
      window.removeEventListener('averia:vault-changed', onChange);
      window.removeEventListener('averia:conv-changed', onChange);
      window.removeEventListener('averia:active-conv', onActive as any);
      window.removeEventListener('averia:active-project', onActiveProj as any);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, profileContext, scope.workspaceId]);

  const newChat = () => {
    navigate('/averia-ai');
    window.dispatchEvent(new CustomEvent('averia:new-chat'));
    if (isMobile) setOpen(false);
  };
  const selectConv = (id: string) => {
    setActiveConvId(id);
    navigate(`/averia-ai?conv=${encodeURIComponent(id)}`);
    window.dispatchEvent(new CustomEvent('averia:select-conv', { detail: { id } }));
    if (isMobile) setOpen(false);
  };
  const startImage = () => {
    navigate('/averia-ai?q=' + encodeURIComponent('Generate an image of '));
    if (isMobile) setOpen(false);
  };
  const goto = (path: string) => { navigate(path); if (isMobile) setOpen(false); };

  const sortedConvs = [...convs].sort((a, b) => {
    const aPinned = pinnedIds.includes(a.id) ? 0 : 1;
    const bPinned = pinnedIds.includes(b.id) ? 0 : 1;
    return aPinned - bPinned;
  });
  const filteredConvs = chatSearch.trim()
    ? sortedConvs.filter(c => (c.title || '').toLowerCase().includes(chatSearch.toLowerCase()))
    : sortedConvs;

  const displayName =
    (user.user_metadata as any)?.full_name || (user.user_metadata as any)?.name || user.email?.split('@')[0] || 'User';
  const avatarUrl = (user.user_metadata as any)?.avatar_url || null;

  const copyThread = async (conv: Conv) => {
    const msgTable = profileContext === 'joint' ? 'shared_ai_messages' : 'ai_messages';
    const { data } = await supabase
      .from(msgTable)
      .select('role, content')
      .eq('conversation_id', conv.id)
      .order('created_at', { ascending: true });
    const txt = (data || []).map((m: any) => `${m.role.toUpperCase()}: ${m.content}`).join('\n\n');
    try {
      await navigator.clipboard.writeText(txt || conv.title);
      toast.success('Copied full thread');
    } catch { toast.error('Copy failed'); }
  };
  const highlight = async (conv: Conv) => {
    const msgTable = profileContext === 'joint' ? 'shared_ai_messages' : 'ai_messages';
    const { data } = await supabase
      .from(msgTable)
      .select('role, content')
      .eq('conversation_id', conv.id)
      .order('created_at', { ascending: true });
    const bullets = (data || []).slice(-8)
      .map((m: any) => `• ${m.role === 'user' ? 'You' : 'Averia'}: ${(m.content || '').replace(/\s+/g, ' ').slice(0, 140)}`)
      .join('\n');
    setHighlightConv(conv);
    setHighlightText(bullets || 'No messages yet.');
  };
  const togglePin = (conv: Conv) => {
    const next = togglePinnedConvId(user.id, profileContext, conv.id);
    setPinnedIds(next);
    toast.success(next.includes(conv.id) ? 'Chat pinned' : 'Chat unpinned');
  };
  const openRename = (conv: Conv) => {
    setRenameConv(conv);
    setRenameValue(conv.title || 'New chat');
  };
  const submitRename = async () => {
    if (!renameConv) return;
    const clean = renameValue.trim();
    if (!clean) return;
    const ok = await renameScopedConversation({
      convId: renameConv.id,
      title: clean,
      isJoint: profileContext === 'joint',
    });
    if (ok) {
      setConvs((prev) => prev.map((item) => (item.id === renameConv.id ? { ...item, title: clean } : item)));
      toast.success('Chat renamed');
      setRenameConv(null);
    } else {
      toast.error('Could not rename chat');
    }
  };
  const deleteConv = async (conv: Conv) => {
    const ok = await deleteScopedConversation({
      convId: conv.id,
      userId: user.id,
      isJoint: profileContext === 'joint',
    });
    if (ok) {
      setConvs((prev) => prev.filter((item) => item.id !== conv.id));
      if (activeConvId === conv.id) {
        setActiveConvId(null);
        navigate('/averia-ai');
        window.dispatchEvent(new CustomEvent('averia:new-chat'));
      }
      toast.success('Chat deleted');
    } else {
      toast.error('Could not delete chat');
    }
  };

  const isPricingActive = location.pathname === '/pricing';
  const isSettingsActive = location.pathname === '/dashboard/settings';
  const isImagesActive = location.pathname === '/averia-ai' && location.search.includes('Generate');
  const isNewsActive = location.pathname === '/news' || location.pathname === '/debunked';
  const isTradeActive = location.pathname.startsWith('/trade');
  const isChatActive = location.pathname === '/chat';
  const isProjectsActive = location.pathname === '/projects';

  const navClass = (active: boolean) =>
    active
      ? '!bg-white !text-black font-semibold shadow-sm'
      : 'bg-transparent text-zinc-300 hover:bg-white/[0.06] hover:text-white';

  const [sidebarScrolling, setSidebarScrolling] = useState(false);
  const scrollTimerRef = useRef<number | null>(null);
  const handleSidebarScroll = () => {
    setSidebarScrolling(true);
    if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = window.setTimeout(() => setSidebarScrolling(false), 750);
  };
  useEffect(() => () => { if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current); }, []);

  const sidebarWidth = open ? (isMobile ? '82vw' : 280) : (isMobile ? 0 : 68);
  const showCollapsedRail = !isMobile && !open;

  const AccountDropdown = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          data-compact-pill
          className={`flex items-center hover:bg-white/[0.07] rounded-full transition ${
            showCollapsedRail ? 'h-9 w-9 justify-center p-0' : 'gap-2.5 flex-1 min-w-0 px-2 py-1.5'
          }`}
          title={displayName}
        >
          <UserAvatar url={avatarUrl} name={displayName} size="sm" />
          {!showCollapsedRail && (
            <div className="flex-1 min-w-0 text-left">
              <div className="text-[13px] font-medium truncate">{displayName}</div>
            </div>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-52 z-[120]" sideOffset={8} collisionPadding={12}>
        <DropdownMenuItem onClick={() => goto('/dashboard')}>Dashboard</DropdownMenuItem>
        <DropdownMenuItem onClick={() => goto('/dashboard/settings')}>Settings</DropdownMenuItem>
        <DropdownMenuItem onClick={() => goto('/pricing')}>
          <Crown className="h-4 w-4 mr-2" /> Upgrade
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive" onClick={async () => { await signOut(); navigate('/'); }}>
          <LogOut className="h-4 w-4 mr-2" /> Sign Out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const Sidebar = (
    <motion.aside
      data-app-sidebar
      initial={false}
      animate={{ width: sidebarWidth }}
      transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
      className={`h-[100dvh] shrink-0 flex flex-col overflow-hidden [&_*]:box-border ${
        showCollapsedRail
          ? 'bg-transparent border-r-0'
          : 'bg-[#16171d] border-r border-white/[0.08]'
      } ${
        isMobile ? 'fixed top-0 bottom-0 left-0 z-[60] max-w-[300px] shadow-2xl' : 'relative z-30'
      }`}
      style={{ width: sidebarWidth as any, maxWidth: isMobile ? 300 : (sidebarWidth as any) }}
    >
      {showCollapsedRail ? (
        /* ================= COLLAPSED DESKTOP / LAPTOP ICON RAIL ================= */
        <div className="h-full w-full flex flex-col items-center justify-between py-2.5 px-1.5">
          <div className="flex flex-col items-center gap-1.5 w-full">
            <button
              type="button"
              data-compact-pill
              onClick={() => setOpen(true)}
              className="h-10 w-10 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-foreground transition"
              aria-label="Expand sidebar"
              title="Expand sidebar"
            >
              <PanelLeft className="h-[18px] w-[18px]" />
            </button>

            <button
              type="button"
              data-compact-pill
              onClick={newChat}
              className="h-10 w-10 rounded-full bg-white/[0.07] hover:bg-white/[0.14] flex items-center justify-center text-foreground transition"
              aria-label="New chat"
              title="New chat"
            >
              <Plus className="h-[18px] w-[18px]" />
            </button>

            <button
              type="button"
              data-compact-pill
              onClick={startImage}
              data-active={isImagesActive ? 'true' : undefined}
              aria-current={isImagesActive ? 'page' : undefined}
              className={`h-10 w-10 rounded-full flex items-center justify-center transition ${navClass(isImagesActive)}`}
              aria-label="Images"
              title="Images"
            >
              <ImageIcon className="h-[18px] w-[18px]" />
            </button>

            <div className="w-7 h-px bg-white/[0.08] my-0.5" />

            <button
              type="button"
              data-compact-pill
              onClick={() => goto('/news')}
              data-active={isNewsActive ? 'true' : undefined}
              aria-current={isNewsActive ? 'page' : undefined}
              className={`h-10 w-10 rounded-full flex items-center justify-center transition ${navClass(isNewsActive)}`}
              aria-label="News"
              title="News"
            >
              <Globe className="h-[18px] w-[18px]" />
            </button>

            <button
              type="button"
              data-compact-pill
              onClick={() => goto('/trade')}
              data-active={isTradeActive ? 'true' : undefined}
              aria-current={isTradeActive ? 'page' : undefined}
              className={`h-10 w-10 rounded-full flex items-center justify-center transition ${navClass(isTradeActive)}`}
              aria-label="Trade"
              title="Trade"
            >
              <TrendingUp className="h-[18px] w-[18px]" />
            </button>

            <button
              type="button"
              data-compact-pill
              onClick={() => goto('/chat')}
              data-active={isChatActive ? 'true' : undefined}
              aria-current={isChatActive ? 'page' : undefined}
              className={`h-10 w-10 rounded-full flex items-center justify-center transition ${navClass(isChatActive)}`}
              aria-label="User Chat"
              title="User Chat"
            >
              <MessageSquare className="h-[18px] w-[18px]" />
            </button>

            <button
              type="button"
              data-compact-pill
              onClick={() => goto('/projects')}
              data-active={isProjectsActive ? 'true' : undefined}
              aria-current={isProjectsActive ? 'page' : undefined}
              className={`h-10 w-10 rounded-full flex items-center justify-center transition ${navClass(isProjectsActive)}`}
              aria-label="All Projects"
              title="All Projects"
            >
              <FolderOpen className="h-[18px] w-[18px]" />
            </button>
          </div>

          <div className="flex flex-col items-center gap-1.5 pt-2 border-t border-white/[0.06] w-full shrink-0">
            <button
              type="button"
              data-compact-pill
              onClick={() => goto('/pricing')}
              data-active={isPricingActive ? 'true' : undefined}
              aria-current={isPricingActive ? 'page' : undefined}
              className={`h-9 w-9 rounded-full flex items-center justify-center transition ${navClass(isPricingActive)}`}
              aria-label="Upgrade"
              title="Upgrade"
            >
              <Crown className="h-4 w-4" />
            </button>
            <NotificationCenter />
            <button
              type="button"
              data-compact-pill
              onClick={() => goto('/dashboard/settings')}
              data-active={isSettingsActive ? 'true' : undefined}
              aria-current={isSettingsActive ? 'page' : undefined}
              className={`h-9 w-9 rounded-full flex items-center justify-center transition ${navClass(isSettingsActive)}`}
              aria-label="Settings"
              title="Settings"
            >
              <Settings className="h-4 w-4" />
            </button>
            {AccountDropdown}
          </div>
        </div>
      ) : (
        /* ================= EXPANDED SIDEBAR ================= */
        <>
          {/* ZONE A — Fixed Top */}
          <div className="shrink-0 bg-[#16171d]">
            <div className="h-14 px-4 py-2.5 flex items-center justify-between gap-2">
              <Link to="/averia-ai" className="flex items-center gap-2.5 min-w-0" onClick={() => isMobile && setOpen(false)}>
                <div className="w-8 h-8 flex items-center justify-center shrink-0"><AveriaLogo size="md" /></div>
                <span className="font-heading font-semibold text-[18px] tracking-tight truncate text-white">
                  Averia AI
                </span>
              </Link>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSearchOpen(prev => {
                      const next = !prev;
                      if (!next) setChatSearch('');
                      return next;
                    });
                  }}
                  data-compact-pill
                  className={`bg-transparent border-0 shadow-none p-1.5 cursor-pointer h-8 w-8 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                    searchOpen
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
                  }`}
                  aria-label={searchOpen ? 'Close chat search' : 'Search chats'}
                  title={searchOpen ? 'Close search' : 'Search chats'}
                >
                  {searchOpen ? <X className="h-[16px] w-[16px]" /> : <Search className="h-[16px] w-[16px]" />}
                </button>
                <button
                  onClick={() => setOpen(false)}
                  data-compact-pill
                  className="bg-transparent border-0 shadow-none p-1.5 text-[#EDEDED] hover:text-white hover:bg-white/[0.07] cursor-pointer h-8 w-8 rounded-full flex items-center justify-center transition-colors shrink-0"
                  aria-label="Collapse sidebar"
                  title="Collapse sidebar"
                >
                  <PanelLeftClose className="h-[18px] w-[18px]" />
                </button>
              </div>
            </div>

            {searchOpen && (
              <div className="px-3 pb-2">
                <label className="w-full h-8 flex items-center gap-2 px-3 rounded-full bg-white/[0.06] border border-white/[0.08] focus-within:border-white/[0.18] transition cursor-text">
                  <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <input
                    autoFocus
                    value={chatSearch}
                    onChange={(e) => setChatSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setChatSearch('');
                        setSearchOpen(false);
                      }
                    }}
                    placeholder="Search chats..."
                    aria-label="Search chats"
                    className="flex-1 min-w-0 bg-transparent border-0 p-0 text-[13px] text-foreground outline-none placeholder:text-zinc-400/80"
                  />
                  {chatSearch && (
                    <button
                      type="button"
                      onClick={() => setChatSearch('')}
                      className="text-zinc-400 hover:text-white p-0.5"
                      aria-label="Clear search"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </label>
              </div>
            )}

            <div className="px-3 pb-2 space-y-1">
              <button
                type="button"
                data-compact-pill
                data-sidebar-pill="new-chat"
                onClick={newChat}
                className="w-full h-9 flex items-center gap-2.5 px-3 rounded-full bg-white/[0.06] text-[13.5px] font-medium hover:bg-white/[0.11] transition truncate text-foreground"
              >
                <Plus className="h-4 w-4 shrink-0" /> <span className="truncate">New chat</span>
              </button>

              <button
                type="button"
                data-compact-pill
                onClick={startImage}
                data-active={isImagesActive ? 'true' : undefined}
                aria-current={isImagesActive ? 'page' : undefined}
                className={`w-full h-9 flex items-center gap-2.5 px-3 rounded-full text-[13.5px] transition truncate ${navClass(isImagesActive)}`}
              >
                <ImageIcon className="h-4 w-4 shrink-0" /> <span className="truncate">Images</span>
              </button>
            </div>
          </div>

          {/* ZONE B — Scrollable Navigation, Projects & Recent Chats */}
          <div
            onScroll={handleSidebarScroll}
            className={`min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-1.5 sidebar-scroll ${sidebarScrolling ? 'is-scrolling' : ''}`}
          >
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                data-compact-pill
                onClick={() => goto('/news')}
                data-active={isNewsActive ? 'true' : undefined}
                aria-current={isNewsActive ? 'page' : undefined}
                className={`flex w-full h-9 items-center gap-2.5 rounded-full px-3 text-[13.5px] transition ${navClass(isNewsActive)}`}
              >
                <Globe className="h-4 w-4 shrink-0" /><span className="truncate">News</span>
              </button>
              <button
                type="button"
                data-compact-pill
                onClick={() => goto('/trade')}
                data-active={isTradeActive ? 'true' : undefined}
                aria-current={isTradeActive ? 'page' : undefined}
                className={`flex w-full h-9 items-center gap-2.5 rounded-full px-3 text-[13.5px] transition ${navClass(isTradeActive)}`}
              >
                <TrendingUp className="h-4 w-4 shrink-0" /><span className="truncate">Trade</span>
              </button>
              <button
                type="button"
                data-compact-pill
                onClick={() => goto('/chat')}
                data-active={isChatActive ? 'true' : undefined}
                aria-current={isChatActive ? 'page' : undefined}
                className={`flex w-full h-9 items-center gap-2.5 rounded-full px-3 text-[13.5px] transition ${navClass(isChatActive)}`}
              >
                <MessageSquare className="h-4 w-4 shrink-0" /><span className="truncate">User Chat</span>
              </button>
              <button
                type="button"
                data-compact-pill
                onClick={() => goto('/projects')}
                data-active={isProjectsActive ? 'true' : undefined}
                aria-current={isProjectsActive ? 'page' : undefined}
                className={`flex w-full h-9 items-center gap-2.5 rounded-full px-3 text-[13.5px] transition ${navClass(isProjectsActive)}`}
              >
                <FolderOpen className="h-4 w-4 shrink-0" /><span className="truncate">All Projects</span>
              </button>
            </div>

            <section className="mt-3 pt-1 pb-1">
              <div className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/80">Recent Projects</div>
              <div className="space-y-0.5">
                {(() => {
                  if (projects.length === 0) {
                    return <div className="px-3 py-1.5 text-[12.5px] text-muted-foreground/70">No projects yet</div>;
                  }
                  const ordered = [...projects].sort((a, b) => {
                    const aActive = a.id === activeProjectId || (a.metadata as any)?.project_id === activeProjectId ? 0 : 1;
                    const bActive = b.id === activeProjectId || (b.metadata as any)?.project_id === activeProjectId ? 0 : 1;
                    return aActive - bActive;
                  });
                  return ordered.slice(0, 2).map((proj, idx) => {
                    const published = !!(proj.metadata && (proj.metadata as any).published);
                    const isCurrent = idx === 0;
                    const linkedConvId = (proj.metadata as any)?.conversation_id;
                    const linkedConv = linkedConvId ? convs.find(c => c.id === linkedConvId) : null;
                    const folderLabel = (proj.metadata as any)?.folder_name || proj.title || 'Untitled Project';
                    const chatHeading =
                      linkedConv?.title && linkedConv.title.trim().toLowerCase() !== folderLabel.trim().toLowerCase()
                        ? linkedConv.title.trim()
                        : null;
                    return (
                      <button
                        key={proj.id}
                        type="button"
                        data-compact-pill
                        onClick={() => { navigate(`/averia-ai?project=${encodeURIComponent(proj.id)}&resume=1`); if (isMobile) setOpen(false); }}
                        title={chatHeading ? `${folderLabel} — ${chatHeading}` : folderLabel}
                        className={`w-full h-8 flex items-center gap-2 px-3 rounded-full text-[13px] transition min-w-0 ${
                          isCurrent
                            ? 'text-foreground/95 bg-white/[0.08] hover:bg-white/[0.12]'
                            : 'text-foreground/75 hover:bg-white/[0.06] hover:text-foreground'
                        }`}
                      >
                        <FolderOpen className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                        <span className="truncate flex-1 text-left min-w-0">
                          <span className="font-medium">{folderLabel}</span>
                          {chatHeading && (
                            <span className="text-zinc-400 font-normal"> · {chatHeading}</span>
                          )}
                        </span>
                        {published && <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-white/10 text-foreground/80 shrink-0">Live</span>}
                      </button>
                    );
                  });
                })()}
              </div>
            </section>

            <section className="mt-2 pt-1 pb-2">
              <div className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/80">Recent Chats</div>
              <div className="space-y-0.5">
                {filteredConvs.length === 0 && <div className="px-3 py-1.5 text-[12.5px] text-muted-foreground/70">No conversations yet</div>}
                {filteredConvs.map(c => {
                  const isActive = activeConvId === c.id;
                  const isPinned = pinnedIds.includes(c.id);
                  return (
                    <div
                      key={c.id}
                      className={`group relative flex items-center rounded-full transition min-w-0 pr-1 ${
                        isActive ? 'bg-white/[0.09]' : 'hover:bg-white/[0.06]'
                      }`}
                    >
                      <button
                        type="button"
                        data-compact-pill
                        onClick={() => selectConv(c.id)}
                        className={`flex-1 min-w-0 h-8 px-3 flex items-center gap-1.5 text-left text-[13px] ${
                          isActive ? 'text-white font-medium' : 'text-foreground/85'
                        }`}
                        title={c.title}
                      >
                        {isPinned && <Pin className="h-3 w-3 shrink-0 text-primary/80" />}
                        <span className="truncate flex-1 min-w-0">{c.title || 'New chat'}</span>
                      </button>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            data-compact-pill
                            className={`h-7 w-7 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-white/[0.08] transition shrink-0 ${
                              isActive ? 'opacity-90' : 'opacity-70 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100'
                            }`}
                            aria-label="Chat options"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreVertical className="h-3.5 w-3.5" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44 z-[120]">
                          <DropdownMenuItem onClick={() => openRename(c)}>
                            <Pencil className="h-4 w-4 mr-2" /> Rename
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => togglePin(c)}>
                            {isPinned ? <PinOff className="h-4 w-4 mr-2" /> : <Pin className="h-4 w-4 mr-2" />}
                            {isPinned ? 'Unpin' : 'Pin'}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => highlight(c)}>
                            <Bookmark className="h-4 w-4 mr-2" /> Highlight
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => copyThread(c)}>
                            <Copy className="h-4 w-4 mr-2" /> Copy
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => deleteConv(c)}>
                            <Trash2 className="h-4 w-4 mr-2" /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* ZONE C — Lower Upgrade Action & Clean Pinned Bottom Footer (Zero Overlap) */}
          <div className="shrink-0 bg-[#16171d] border-t border-white/[0.08] px-3 pt-2 pb-2.5 space-y-1.5">
            <button
              type="button"
              data-compact-pill
              onClick={() => goto('/pricing')}
              data-active={isPricingActive ? 'true' : undefined}
              aria-current={isPricingActive ? 'page' : undefined}
              className={`w-full h-9 flex items-center gap-2.5 px-3 rounded-full text-[13.5px] font-medium transition ${
                isPricingActive
                  ? '!bg-white !text-black shadow-sm'
                  : 'text-foreground/90 hover:bg-white/[0.06]'
              }`}
            >
              <Crown className={`h-4 w-4 shrink-0 ${isPricingActive ? 'text-black' : 'text-purple-400'}`} />
              <span className="truncate">Upgrade</span>
            </button>

            <div className="flex items-center justify-between gap-2 min-w-0 pt-0.5">
              <div className="flex-1 min-w-0">
                {AccountDropdown}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <NotificationCenter />
                <button
                  type="button"
                  data-compact-pill
                  onClick={() => goto('/dashboard/settings')}
                  data-active={isSettingsActive ? 'true' : undefined}
                  aria-current={isSettingsActive ? 'page' : undefined}
                  className={`h-9 w-9 shrink-0 rounded-full flex items-center justify-center transition ${
                    isSettingsActive
                      ? '!bg-white !text-black shadow-sm'
                      : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.07]'
                  }`}
                  aria-label="Settings"
                  title="Settings"
                >
                  <Settings className="h-[17px] w-[17px]" />
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </motion.aside>
  );

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-background text-foreground">
      {isMobile && open && (
        <div
          className="fixed inset-0 z-[55] bg-background/60 backdrop-blur-sm"
          onClick={() => setOpen(false)}
        />
      )}
      {Sidebar}

      {isMobile && !open && !folderDrawerOpen && (
        <button
          onClick={() => setOpen(true)}
          data-app-chrome
          data-compact-pill
          className={`fixed top-2 left-3 z-[45] h-10 w-10 rounded-full bg-[#16171d]/85 border border-white/[0.08] backdrop-blur-xl flex items-center justify-center hover:bg-secondary/60 transition-all duration-200 ${
            smartFloatingTrigger.visible
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 -translate-y-2 pointer-events-none'
          }`}
          aria-label="Open sidebar"
          title="Open sidebar"
        >
          <PanelLeft className="h-[18px] w-[18px]" />
        </button>
      )}

      <main className="app-ambient-mesh flex-1 min-w-0 overflow-x-hidden overflow-y-auto relative">
        {children}
      </main>


      <Dialog open={!!renameConv} onOpenChange={(v) => !v && setRenameConv(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base">Rename chat</DialogTitle>
            <DialogDescription>Choose a new name for this conversation.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitRename();
            }}
            className="space-y-4"
          >
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              placeholder="Conversation title"
              className="w-full h-10 px-3 rounded-lg bg-secondary/50 border border-border text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/50"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameConv(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:bg-secondary/60 transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition"
              >
                Save
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!highlightConv} onOpenChange={(v) => !v && setHighlightConv(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bookmark className="h-4 w-4 text-primary" /> Thread highlights
            </DialogTitle>
            <DialogDescription className="truncate">{highlightConv?.title}</DialogDescription>
          </DialogHeader>
          <pre className="whitespace-pre-wrap text-[13px] leading-relaxed bg-secondary/30 border border-border rounded-lg p-3 max-h-[50vh] overflow-auto">
            {highlightText}
          </pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}

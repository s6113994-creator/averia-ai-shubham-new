import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft, Play, Pause, Search, Share2, Globe,
  Film, Smartphone, Image as ImageIcon, FileText,
  Heart, Bookmark, Volume2, VolumeX, Loader2, Maximize2, Subtitles, X, MessageSquare,
} from 'lucide-react';
import { toast } from 'sonner';
import { VerificationBadge } from './VerificationBadge';
import { TrustScoreBadge } from './TrustScoreBadge';
import { EvidenceDeepDive } from './EvidenceDeepDive';
import { NewsMediaCard } from './NewsMediaCard';
import { useIsMobile } from '@/hooks/use-mobile';
import { getArticleActivityKey, useUserNewsActivity } from '@/hooks/useUserNewsActivity';
import { formatNewsDate, displayTrustScore } from '@/lib/date';
import { stripHtml } from '@/lib/text';
import { enrichExecutiveSummary, getImmediateExecutiveSummary } from '@/lib/executiveSummary';
import {
  buildUserBehaviorProfile,
  rankUpNextRecommendations,
  recordWatchDurationSignal,
} from '@/lib/upNextRecommender';
import { fetchNewsItemsPage, upgradeThumbnailQuality } from '@/lib/newsFeedClient';
import type { MediaNewsArticle, MediaType } from '@/types/news-media';

const SUBSECTIONS: { id: MediaType; label: string; icon: typeof Film }[] = [
  { id: 'long_video', label: 'Video', icon: Film },
  { id: 'short_video', label: 'Reels', icon: Smartphone },
  { id: 'image', label: 'Image', icon: ImageIcon },
  { id: 'text', label: 'Text', icon: FileText },
];

const IDLE_MS = 3 * 60 * 1000;

interface NewsMediaContainerProps {
  /** Full pool of articles for the active mode ('non_ai' or 'ai') — never mixed. */
  articles: MediaNewsArticle[];
  initialId: string;
  mode: 'non_ai' | 'ai';
  onClose: () => void;
  onLoadMore?: (type: MediaType) => void;
  loadingMore?: boolean;
  hasMoreReels?: boolean;
  onActiveArticleChange?: (article: MediaNewsArticle) => void;
}

function domainOf(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

function extractYouTubeId(input?: string | null): string | undefined {
  if (!input) return undefined;
  const m = input.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/,
  );
  return m?.[1];
}

function ytIdOf(a?: MediaNewsArticle): string | undefined {
  if (!a) return undefined;
  return a.videoId || extractYouTubeId(a.videoUrl) || extractYouTubeId(a.url);
}

function isPlayableHtml5VideoUrl(url?: string | null): boolean {
  if (!url) return false;
  if (/(?:youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(url)) return false;
  return (
    /\.(mp4|webm|mov|m4v|ogg|m3u8)(?:$|[?#])/i.test(url) ||
    /\/storage\/v1\/object\//i.test(url)
  );
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/** YouTube-grade compact HTML5 video player for user-uploaded or direct MP4/WebM streams. */
function CompactHtml5VideoPlayer({ src, poster, title }: { src: string; poster?: string | null; title: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [captionsOn, setCaptionsOn] = useState(false);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) { v.play().catch(() => {}); setPlaying(true); }
    else { v.pause(); setPlaying(false); }
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  };

  const cycleSpeed = () => {
    const speeds = [0.75, 1, 1.25, 1.5, 2];
    const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
    setSpeed(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else el.requestFullscreen?.().catch(() => {});
  };

  return (
    <div ref={containerRef} className="relative w-full aspect-video lg:max-h-[72dvh] bg-black overflow-hidden group block">
      <video
        ref={videoRef}
        src={src}
        poster={poster || undefined}
        autoPlay
        playsInline
        onClick={togglePlay}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        className="w-full h-full object-contain bg-black cursor-pointer block"
        aria-label={title}
      />

      {captionsOn && (
        <div className="pointer-events-none absolute inset-x-6 bottom-12 flex justify-center">
          <span className="rounded bg-black/75 px-2.5 py-1 text-xs text-white line-clamp-1">
            {stripHtml(title)}
          </span>
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-3 pt-4 pb-2 flex flex-col gap-1.5">
        <input
          type="range"
          min={0}
          max={duration || 100}
          step={0.1}
          value={currentTime}
          onChange={(e) => {
            const val = Number(e.target.value);
            setCurrentTime(val);
            if (videoRef.current) videoRef.current.currentTime = val;
          }}
          className="w-full h-1 accent-white cursor-pointer"
          aria-label="Seek timeline"
        />
        <div className="flex items-center justify-between gap-2 text-white text-xs">
          <div className="flex items-center gap-2">
            <button type="button" data-compact-pill data-preserve-global-button onClick={togglePlay} className="h-7 w-7 rounded-full hover:bg-white/15 flex items-center justify-center" aria-label={playing ? 'Pause' : 'Play'}>
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
            </button>
            <button type="button" data-compact-pill data-preserve-global-button onClick={toggleMute} className="h-7 w-7 rounded-full hover:bg-white/15 flex items-center justify-center" aria-label={muted ? 'Unmute' : 'Mute'}>
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
            <span className="text-[11px] tabular-nums text-white/85">
              {formatClock(currentTime)} / {formatClock(duration)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-compact-pill
              data-preserve-global-button
              onClick={() => setCaptionsOn((v) => !v)}
              className={`h-7 px-2 rounded-md text-[11px] flex items-center gap-1 ${captionsOn ? 'bg-white/25 text-white' : 'hover:bg-white/15 text-white/80'}`}
              title="Toggle captions"
            >
              <Subtitles className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-compact-pill
              data-preserve-global-button
              onClick={cycleSpeed}
              className="h-7 px-2 rounded-md hover:bg-white/15 text-[11px] font-medium tabular-nums"
              title="Playback speed"
            >
              {speed}x
            </button>
            <button
              type="button"
              data-compact-pill
              data-preserve-global-button
              onClick={toggleFullscreen}
              className="h-7 w-7 rounded-full hover:bg-white/15 flex items-center justify-center"
              aria-label="Fullscreen"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoStrip({ article }: { article: MediaNewsArticle }) {
  const score = displayTrustScore(article);
  return (
    <div className="flex items-center gap-2 flex-wrap text-[12.5px] text-muted-foreground">
      <span className="font-medium text-foreground/90">{article.source.name}</span>
      <span className="opacity-40">•</span>
      <VerificationBadge score={score} isAi={article.newsCategory === 'ai'} />
      <TrustScoreBadge score={score} />
      <span className="opacity-40">•</span>
      <span>{formatNewsDate(article.publishedAt)}</span>
    </div>
  );
}

function ActionPills({
  liked, saved, onLike, onSave, onShare, onEvidence, className = '',
}: {
  liked: boolean;
  saved: boolean;
  onLike: () => void;
  onSave: () => void;
  onShare: () => void;
  onEvidence: () => void;
  className?: string;
}) {
  const base = 'inline-flex items-center gap-2 h-9 px-3.5 rounded-full text-[12.5px] font-medium bg-white/[0.06] text-foreground/90 hover:bg-white/[0.12] transition active:scale-95';
  return (
    <div className={`flex flex-nowrap sm:flex-wrap overflow-x-auto scrollbar-hide gap-2 pb-0.5 ${className}`}>
      <button
        type="button"
        data-compact-pill
        data-preserve-global-button
        aria-pressed={liked}
        onClick={onLike}
        className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-full text-[12.5px] font-medium transition active:scale-95 ${
          liked
            ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
            : 'bg-white/[0.06] text-foreground/90 hover:bg-white/[0.12]'
        }`}
      >
        <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} /> {liked ? 'Liked' : 'Like'}
      </button>
      <button
        type="button"
        data-compact-pill
        data-active={saved ? 'true' : undefined}
        aria-pressed={saved}
        onClick={onSave}
        className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-full text-[12.5px] transition active:scale-95 ${
          saved
            ? '!bg-white !text-black font-semibold shadow-sm'
            : 'bg-white/[0.06] text-foreground/90 font-medium hover:bg-white/[0.12]'
        }`}
      >
        <Bookmark className={`h-3.5 w-3.5 ${saved ? 'fill-current' : ''}`} /> {saved ? 'Saved' : 'Save'}
      </button>
      <button type="button" data-compact-pill className={base} onClick={onShare}>
        <Share2 className="h-3.5 w-3.5" /> Share
      </button>
      <button type="button" data-compact-pill className={base} onClick={onEvidence}>
        <Search className="h-3.5 w-3.5" /> View AI Evidence
      </button>
    </div>
  );
}

/** Averia Agentic AI Executive Summary — comprehensive 150–250 word editorial synthesis + cache. */
function ExecutiveSummary({ article }: { article: MediaNewsArticle }) {
  const [summaryText, setSummaryText] = useState<string>(() => getImmediateExecutiveSummary(article));
  const [enriching, setEnriching] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSummaryText(getImmediateExecutiveSummary(article));
    setEnriching(true);
    enrichExecutiveSummary(article)
      .then((text) => {
        if (!cancelled && text) setSummaryText(text);
      })
      .finally(() => {
        if (!cancelled) setEnriching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [article]);

  return (
    <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
      <div className="flex items-center gap-2 mb-2.5 flex-wrap">
        <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
        <p className="text-[13px] font-semibold">Averia Executive Summary</p>
        {enriching && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
        <span className="ml-auto">
          <VerificationBadge score={displayTrustScore(article)} isAi={article.newsCategory === 'ai'} />
        </span>
      </div>
      <p className="text-[14px] leading-relaxed text-foreground/90 whitespace-pre-line">
        {summaryText}
      </p>
      <p className="text-[11.5px] text-muted-foreground mt-3">Source: {domainOf(article.url)}</p>
    </div>
  );
}

function AudioPlayer({ article }: { article: MediaNewsArticle }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const bars = useMemo(() => Array.from({ length: 56 }, (_, i) => 20 + ((i * 37) % 60)), []);

  const toggle = () => {
    const el = ref.current;
    if (!el || !article.audioUrl) { setPlaying(p => !p); return; }
    if (el.paused) { el.play(); setPlaying(true); } else { el.pause(); setPlaying(false); }
  };

  return (
    <div className="rounded-2xl bg-white/[0.04] p-5">
      <div className="flex items-center gap-4">
        <button
          onClick={toggle}
          className="h-14 w-14 rounded-full bg-foreground text-background flex items-center justify-center shrink-0"
          aria-label={playing ? 'Pause' : 'Play'}
        >
          {playing ? <Pause className="h-6 w-6" /> : <Play className="h-6 w-6 ml-0.5" />}
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-end gap-[2px] h-14">
            {bars.map((h, i) => (
              <div
                key={i}
                className="flex-1 rounded-full bg-white/25"
                style={{
                  height: `${playing ? h : h * 0.55}%`,
                  transition: 'height 240ms ease',
                  transitionDelay: `${(i % 8) * 40}ms`,
                  background: (i / bars.length) * 100 < progress ? 'hsl(var(--foreground) / 0.75)' : undefined,
                }}
              />
            ))}
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={progress}
            onChange={(e) => {
              const v = Number(e.target.value);
              setProgress(v);
              const el = ref.current;
              if (el && el.duration) el.currentTime = (v / 100) * el.duration;
            }}
            className="w-full mt-3 accent-white h-1"
          />
        </div>
        <Volume2 className="h-5 w-5 text-muted-foreground shrink-0" />
      </div>
      {article.audioUrl && (
        <audio
          ref={ref}
          src={article.audioUrl}
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            if (el.duration) setProgress((el.currentTime / el.duration) * 100);
          }}
          onEnded={() => setPlaying(false)}
          className="hidden"
        />
      )}
    </div>
  );
}

function reelPosterOf(reel: MediaNewsArticle, vid?: string): string {
  const upgraded = upgradeThumbnailQuality(reel.urlToImage, vid);
  if (upgraded && !upgraded.includes('placeholder')) return upgraded;
  if (vid) return `https://i.ytimg.com/vi/${vid}/hq720.jpg`;
  return '/placeholder.svg';
}

function ReelHtml5Video({
  src,
  poster,
  active,
  muted,
  onAutoMuted,
  title,
  fullBleed,
  onReady,
}: {
  src: string;
  poster: string;
  active: boolean;
  muted: boolean;
  onAutoMuted?: () => void;
  title: string;
  fullBleed?: boolean;
  onReady?: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = muted;
    if (!active) {
      el.pause();
      if (el.currentTime > 0) el.currentTime = 0;
      return;
    }

    let cancelled = false;
    const startPlayback = async () => {
      try {
        await el.play();
        if (!cancelled) onReady?.();
      } catch {
        // Browsers block unmuted programmatic play after swipe — seamlessly fall back to muted autoplay so it never stalls at 0:00
        if (!el.muted) {
          el.muted = true;
          onAutoMuted?.();
          try {
            await el.play();
            if (!cancelled) onReady?.();
          } catch {
            // ignore
          }
        }
      }
    };

    void startPlayback();
    return () => {
      cancelled = true;
    };
  }, [active, muted, onAutoMuted, onReady]);

  return (
    <video
      ref={ref}
      src={src}
      poster={poster}
      preload="auto"
      autoPlay={active}
      muted={muted}
      loop
      playsInline
      disablePictureInPicture
      controls={active}
      onLoadedData={onReady}
      onCanPlay={onReady}
      onPlaying={onReady}
      aria-label={title}
      className={`absolute inset-0 w-full h-full bg-black ${fullBleed ? 'object-cover' : 'object-contain'}`}
    />
  );
}

/* ============ YouTube Shorts-style vertical snap reel feed ============ */
function ReelsFeed({
  reels,
  startId,
  mode,
  isMobile,
  chatDockOpen,
  onToggleChatDock,
  onClose,
  onActiveChange,
  isLiked,
  isSaved,
  onLike,
  onSave,
  onEvidence,
  onShare,
  onLoadMoreReels,
  hasMoreReels,
  loadingMoreReels,
}: {
  reels: MediaNewsArticle[];
  startId: string;
  mode: 'non_ai' | 'ai';
  isMobile: boolean;
  chatDockOpen: boolean;
  onToggleChatDock: () => void;
  onClose: () => void;
  onActiveChange: (id: string) => void;
  isLiked: (a: MediaNewsArticle) => boolean;
  isSaved: (a: MediaNewsArticle) => boolean;
  onLike: (a: MediaNewsArticle) => void;
  onSave: (a: MediaNewsArticle) => void;
  onEvidence: () => void;
  onShare: (a: MediaNewsArticle) => void;
  onLoadMoreReels?: () => void;
  hasMoreReels?: boolean;
  loadingMoreReels?: boolean;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const activeIframeRef = useRef<HTMLIFrameElement | null>(null);
  const [activeId, setActiveId] = useState(startId);
  const [ready, setReady] = useState<Record<string, boolean>>({});
  // Start muted by default for YouTube iframes/HTML5 swipe autoplay so Chrome/Safari NEVER stall at 0:00, with 1-tap Sound toggle
  const [reelsMuted, setReelsMuted] = useState(true);
  const [summaryReel, setSummaryReel] = useState<MediaNewsArticle | null>(null);
  const initialScrolledRef = useRef(false);

  const activeIdx = useMemo(() => {
    const found = reels.findIndex((r) => r.id === activeId);
    return found >= 0 ? found : 0;
  }, [reels, activeId]);

  const sendYtCommand = useCallback((func: string, args: unknown[] = []) => {
    const win = activeIframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
    } catch {
      // ignore cross-origin postMessage failure
    }
  }, []);

  const toggleSound = useCallback(() => {
    setReelsMuted((prev) => {
      const next = !prev;
      if (next) {
        sendYtCommand('mute');
      } else {
        sendYtCommand('unMute');
        sendYtCommand('setVolume', [100]);
        sendYtCommand('playVideo');
      }
      return next;
    });
  }, [sendYtCommand]);

  // Warm YouTube & media origins once so iframe handshake & HD streams start immediately
  useEffect(() => {
    const hosts = ['https://www.youtube.com', 'https://i.ytimg.com', 'https://www.youtube-nocookie.com'];
    const links: HTMLLinkElement[] = [];
    for (const href of hosts) {
      if (!document.head.querySelector(`link[rel="preconnect"][href="${href}"]`)) {
        const link = document.createElement('link');
        link.rel = 'preconnect';
        link.href = href;
        link.crossOrigin = 'anonymous';
        document.head.appendChild(link);
        links.push(link);
      }
    }
    return () => {
      links.forEach((l) => l.remove());
    };
  }, []);

  // Safety fallback: never allow poster overlay to linger and hide the playing reel if onLoad/onCanPlay delays
  useEffect(() => {
    if (!activeId || ready[activeId]) return;
    const timer = window.setTimeout(() => {
      setReady((prev) => (prev[activeId] ? prev : { ...prev, [activeId]: true }));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [activeId, ready]);

  // Prefetch HD poster frames for previous & next reels so swipes display crisp visuals immediately
  useEffect(() => {
    const start = Math.max(0, activeIdx - 1);
    const end = Math.min(reels.length, activeIdx + 5);
    for (let i = start; i < end; i++) {
      const candidate = reels[i];
      if (!candidate) continue;
      const url = reelPosterOf(candidate, ytIdOf(candidate));
      if (url && url !== '/placeholder.svg') {
        const img = new window.Image();
        img.src = url;
      }
    }
  }, [activeIdx, reels]);

  // Land once on the reel the user tapped without snapping backwards during infinite pagination
  useEffect(() => {
    if (initialScrolledRef.current) return;
    const el = scrollerRef.current?.querySelector<HTMLElement>(`[data-reel-id="${startId}"]`);
    if (el) {
      el.scrollIntoView({ block: 'start' });
      initialScrolledRef.current = true;
    }
  }, [startId, reels.length]);

  useEffect(() => {
    const root = scrollerRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.72) {
            const id = (entry.target as HTMLElement).dataset.reelId!;
            setActiveId(id);
            onActiveChange(id);
            const idx = reels.findIndex((r) => r.id === id);
            if (idx >= reels.length - 5 && hasMoreReels !== false && !loadingMoreReels) {
              onLoadMoreReels?.();
            }
          }
        }
      },
      { root, threshold: [0.72] },
    );
    root.querySelectorAll('[data-reel-id]').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [reels, onActiveChange, onLoadMoreReels, hasMoreReels, loadingMoreReels]);

  const markReady = useCallback((id: string) => {
    setReady((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
  }, []);

  const renderActions = (reel: MediaNewsArticle, desktopOutside: boolean) => {
    const btnCls = desktopOutside
      ? 'h-11 w-11 rounded-full flex items-center justify-center transition active:scale-95 bg-white/[0.08] hover:bg-white/[0.16] text-white'
      : 'h-9 w-9 rounded-full backdrop-blur-md flex items-center justify-center transition active:scale-95 bg-black/60 hover:bg-black/80 text-white';

    const items = [
      {
        key: 'like',
        label: 'Like',
        active: isLiked(reel),
        activeClass: 'bg-rose-500/90 text-white hover:bg-rose-500',
        onClick: () => onLike(reel),
        icon: <Heart className={`h-4 w-4 ${isLiked(reel) ? 'fill-current' : ''}`} />,
      },
      {
        key: 'save',
        label: isSaved(reel) ? 'Saved' : 'Save',
        active: isSaved(reel),
        activeClass: '!bg-white !text-black shadow-sm',
        onClick: () => onSave(reel),
        icon: <Bookmark className={`h-4 w-4 ${isSaved(reel) ? 'fill-current' : ''}`} />,
      },
      {
        key: 'share',
        label: 'Share',
        active: false,
        activeClass: '',
        onClick: () => onShare(reel),
        icon: <Share2 className="h-4 w-4" />,
      },
      {
        key: 'chat',
        label: 'Chat',
        active: chatDockOpen,
        activeClass: '!bg-white !text-black shadow-sm',
        onClick: onToggleChatDock,
        icon: <MessageSquare className="h-4 w-4" />,
      },
      {
        key: 'summary',
        label: 'Summary',
        active: false,
        activeClass: '',
        onClick: () => setSummaryReel(reel),
        icon: <FileText className="h-4 w-4" />,
      },
      {
        key: 'evidence',
        label: 'Evidence',
        active: false,
        activeClass: '',
        onClick: onEvidence,
        icon: <Search className="h-4 w-4" />,
      },
    ];

    return items.map((item) => (
      <div key={item.key} className="flex flex-col items-center gap-0.5">
        <button
          type="button"
          data-compact-pill
          data-preserve-global-button
          data-active={item.active && item.activeClass.includes('!bg-white') ? 'true' : undefined}
          aria-pressed={item.active}
          onClick={item.onClick}
          title={item.label}
          className={`${btnCls} ${item.active && item.activeClass ? item.activeClass : ''}`}
        >
          {item.icon}
        </button>
        {desktopOutside && (
          <span className="text-[10.5px] font-medium text-white/75 select-none">{item.label}</span>
        )}
      </div>
    ));
  };

  return (
    <div className="relative h-full w-full bg-black">
      {/* Desktop/Laptop top-left Back + Reels badge + Sound toggle */}
      {!isMobile && (
        <div className="absolute top-3 left-3 z-30 flex items-center gap-2 pointer-events-none">
          <button
            type="button"
            data-compact-pill
            data-preserve-global-button
            onClick={(e) => { e.stopPropagation(); onClose(); }}
            className="pointer-events-auto h-9 w-9 rounded-full bg-white/[0.1] hover:bg-white/[0.2] backdrop-blur-md flex items-center justify-center text-white transition active:scale-95"
            aria-label="Back to feed"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white/[0.08] backdrop-blur-md text-white/90">
            {mode === 'ai' ? 'AI Reels' : 'Reels'}
          </span>
          <button
            type="button"
            data-compact-pill
            data-preserve-global-button
            onClick={toggleSound}
            className={`pointer-events-auto h-8 px-2.5 rounded-full backdrop-blur-md inline-flex items-center gap-1.5 text-[11px] font-medium transition active:scale-95 ${
              !reelsMuted ? '!bg-white !text-black font-semibold' : 'bg-white/[0.1] text-white hover:bg-white/[0.2]'
            }`}
            aria-label={reelsMuted ? 'Unmute reels' : 'Mute reels'}
          >
            {reelsMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            <span>{reelsMuted ? 'Tap for sound' : 'Sound on'}</span>
          </button>
        </div>
      )}

      <div
        ref={scrollerRef}
        className="h-full w-full overflow-y-auto snap-y snap-mandatory scrollbar-hide overscroll-contain"
      >
        {reels.map((reel, idx) => {
          const isActive = reel.id === activeId;
          const isNearby = Math.abs(idx - activeIdx) <= 1;
          const vid = ytIdOf(reel);
          const directVideo = !vid && isPlayableHtml5VideoUrl(reel.videoUrl) ? reel.videoUrl : undefined;
          const useDirectMp4 = Boolean(directVideo);
          const posterUrl = reelPosterOf(reel, vid);
          const score = displayTrustScore(reel);
          const mediaReady = Boolean(ready[reel.id]);

          const mediaStage = (
            <>
              {/* Instant HD poster shown ONLY until video/iframe renders frame — zero nested background card behind player */}
              {!mediaReady && (
                <img
                  src={posterUrl}
                  alt={stripHtml(reel.title)}
                  loading={Math.abs(idx - activeIdx) <= 2 ? 'eager' : 'lazy'}
                  className="absolute inset-0 w-full h-full bg-black pointer-events-none object-cover"
                  onError={(e) => {
                    const img = e.target as HTMLImageElement;
                    if (vid && img.src.includes('hq720.jpg')) {
                      img.src = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
                    } else {
                      img.src = '/placeholder.svg';
                    }
                  }}
                />
              )}

              {useDirectMp4 && isNearby && directVideo ? (
                <ReelHtml5Video
                  src={directVideo}
                  poster={posterUrl}
                  active={isActive}
                  muted={reelsMuted}
                  onAutoMuted={() => setReelsMuted(true)}
                  title={reel.title}
                  fullBleed
                  onReady={() => markReady(reel.id)}
                />
              ) : isActive && vid ? (
                <iframe
                  ref={isActive ? activeIframeRef : undefined}
                  key={vid}
                  src={`https://www.youtube.com/embed/${vid}?autoplay=1&mute=1&enablejsapi=1&playsinline=1&loop=1&playlist=${vid}&controls=1&rel=0&modestbranding=1&vq=hd1080`}
                  className="absolute inset-0 w-full h-full border-0 bg-black block scale-[1.02]"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  title={reel.title}
                  onLoad={() => {
                    markReady(reel.id);
                    sendYtCommand('playVideo');
                    if (!reelsMuted) {
                      sendYtCommand('unMute');
                      sendYtCommand('setVolume', [100]);
                    }
                  }}
                />
              ) : null}
            </>
          );

          /* ------- MOBILE REEL SLIDE: single full-bleed viewport + zero overlapping text/badges ------- */
          if (isMobile) {
            return (
              <div
                key={reel.id}
                data-reel-id={reel.id}
                className={`relative h-full w-full snap-start snap-always bg-black flex flex-col overflow-hidden transition-[padding] duration-200 ${
                  chatDockOpen ? 'pb-[94px]' : 'pb-[env(safe-area-inset-bottom)]'
                }`}
              >
                {/* Clean minimal top bar (no duplicate headline) + 1-tap Sound pill */}
                <div className="h-11 shrink-0 px-3 flex items-center justify-between gap-2 bg-black z-20">
                  <button
                    type="button"
                    data-compact-pill
                    data-preserve-global-button
                    onClick={(e) => { e.stopPropagation(); onClose(); }}
                    className="h-8 w-8 rounded-full bg-white/[0.1] hover:bg-white/[0.2] flex items-center justify-center text-white transition active:scale-95"
                    aria-label="Back to feed"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-compact-pill
                      data-preserve-global-button
                      onClick={toggleSound}
                      className={`h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-medium transition active:scale-95 ${
                        !reelsMuted ? '!bg-white !text-black font-semibold' : 'bg-white/[0.1] text-white'
                      }`}
                      aria-label={reelsMuted ? 'Unmute reel' : 'Mute reel'}
                    >
                      {reelsMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                      <span>{reelsMuted ? 'Sound' : 'On'}</span>
                    </button>
                    <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white/[0.1] text-white/90">
                      {mode === 'ai' ? 'AI Reels' : 'Reels'}
                    </span>
                  </div>
                </div>

                {/* Single clean full-bleed video viewport (no nested card, no overlapping title/badges) */}
                <div className="relative flex-1 min-h-0 w-full bg-black overflow-hidden">
                  {mediaStage}

                  {/* Vertical right-edge action stack aligned cleanly without covering video center */}
                  <div className="absolute right-2 bottom-2.5 z-20 flex flex-col items-center gap-2">
                    {renderActions(reel, false)}
                  </div>
                </div>

                {/* Dedicated non-overlapping bottom title & badge bar below video frame */}
                <div className="shrink-0 bg-black px-3.5 py-2 border-t border-white/[0.06] z-20">
                  <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                    <span className="text-[11.5px] font-medium text-white/85 truncate max-w-[140px]">
                      {reel.source.name}
                    </span>
                    <VerificationBadge score={score} isAi={reel.newsCategory === 'ai'} />
                    <TrustScoreBadge score={score} />
                    <span className="text-[11px] text-white/55 ml-auto">{formatNewsDate(reel.publishedAt)}</span>
                  </div>
                  <p className="text-[13.5px] font-medium leading-snug line-clamp-2 text-white">
                    {stripHtml(reel.title)}
                  </p>
                </div>
              </div>
            );
          }

          /* ------- DESKTOP / LAPTOP REEL SLIDE: full top-to-bottom 9:16 card + external side info & 6 actions ------- */
          return (
            <div
              key={reel.id}
              data-reel-id={reel.id}
              className={`relative h-full w-full snap-start snap-always bg-black flex items-center justify-center px-3 lg:px-5 py-3 overflow-hidden transition-[padding] duration-200 ${
                chatDockOpen ? 'pb-24' : ''
              }`}
            >
              <div className="flex items-end justify-center gap-3 lg:gap-4 h-full min-h-0 max-w-full">
                {/* Left-side external Title & Metadata column (outside card, full wrap without clipping) */}
                <div className="hidden md:flex flex-col justify-end w-44 lg:w-52 xl:w-64 min-w-0 shrink pb-3 pt-12 text-left">
                  <div className="flex items-center gap-1.5 flex-wrap mb-2">
                    <VerificationBadge score={score} isAi={reel.newsCategory === 'ai'} />
                    <TrustScoreBadge score={score} />
                  </div>
                  <p className="text-[14px] lg:text-[15px] font-semibold leading-snug text-white break-words line-clamp-5">
                    {stripHtml(reel.title)}
                  </p>
                  <p className="text-[11.5px] text-white/65 mt-2 truncate">
                    {reel.source.name} · {formatNewsDate(reel.publishedAt)}
                  </p>
                </div>

                {/* Full top-to-bottom 9:16 Shorts card — ZERO text, ZERO badges, ZERO buttons inside */}
                <div className="relative h-[calc(100dvh-1.5rem)] min-h-0 aspect-[9/16] rounded-2xl overflow-hidden bg-black shadow-2xl shrink-0 border border-white/[0.08]">
                  {mediaStage}
                </div>

                {/* 6 Vertical Action Buttons OUTSIDE right side of the Reel card */}
                <div className="flex flex-col items-center justify-end gap-2.5 shrink-0 pb-2">
                  {renderActions(reel, true)}
                </div>
              </div>
            </div>
          );
        })}

        {hasMoreReels !== false && (
          <div className="h-16 flex items-center justify-center bg-black text-white/70 text-xs gap-2 snap-none">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading more Reels...</span>
          </div>
        )}
      </div>

      {/* Expandable 150–250 word Executive Summary Overlay for active Reel */}
      <AnimatePresence>
        {summaryReel && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="absolute inset-x-3 bottom-24 md:bottom-6 md:max-w-lg md:mx-auto z-30 rounded-2xl border border-white/15 bg-background/95 backdrop-blur-2xl p-4 shadow-2xl max-h-[55dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold truncate">{stripHtml(summaryReel.title)}</span>
              <button
                type="button"
                data-compact-pill
                onClick={() => setSummaryReel(null)}
                className="h-7 w-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
                aria-label="Close summary"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <ExecutiveSummary article={summaryReel} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function NewsMediaContainer({
  articles,
  initialId,
  mode,
  onClose,
  onLoadMore,
  loadingMore,
  hasMoreReels,
  onActiveArticleChange,
}: NewsMediaContainerProps) {
  const isMobile = useIsMobile();
  const { likedItems, savedItems, watchHistory, isLiked, isSaved, toggleLike, toggleSave, recordWatch } = useUserNewsActivity();
  const [stack, setStack] = useState<string[]>([initialId]);
  const [showEvidence, setShowEvidence] = useState(false);
  const [backVisible, setBackVisible] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [reelChatOpen, setReelChatOpen] = useState(false);
  const [supaRecommendations, setSupaRecommendations] = useState<MediaNewsArticle[]>([]);
  const idleTimer = useRef<number | null>(null);
  const watchStartRef = useRef<{ key: string; at: number } | null>(null);
  const drawerTouchStartY = useRef<number | null>(null);

  const currentId = stack[stack.length - 1];
  const current = articles.find((a) => a.id === currentId) || supaRecommendations.find((a) => a.id === currentId) || articles[0];
  const [subsection, setSubsection] = useState<MediaType>(
    SUBSECTIONS.some((s) => s.id === current?.mediaType) ? (current!.mediaType as MediaType) : 'long_video',
  );

  // Record watch + track dwell duration for personalized Up Next ranking
  useEffect(() => {
    if (!current) return;
    recordWatch(current);
    onActiveArticleChange?.(current);
    const key = getArticleActivityKey(current);
    watchStartRef.current = { key, at: Date.now() };
    return () => {
      if (watchStartRef.current) {
        recordWatchDurationSignal(watchStartRef.current.key, Date.now() - watchStartRef.current.at);
      }
    };
  }, [current, recordWatch, onActiveArticleChange]);

  const isReel = current?.mediaType === 'short_video';

  /* --- immersive chrome lockdown & auto-collapse global sidebar --- */
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('averia:collapse-sidebar'));
    document.body.classList.add('averia-immersive');
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.dispatchEvent(
        new CustomEvent('averia:media-viewer-state', {
          detail: { open: false, isReel: false, chatDockOpen: true },
        }),
      );
      document.body.classList.remove('averia-immersive');
      document.body.style.overflow = prev;
    };
  }, []);

  // Collapse the chat bar whenever entering Reels so the vertical frame starts 100% full-height and unobstructed
  useEffect(() => {
    if (isReel) {
      setReelChatOpen(false);
    }
  }, [isReel]);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('averia:media-viewer-state', {
        detail: {
          open: true,
          isReel,
          chatDockOpen: isReel ? reelChatOpen : true,
        },
      }),
    );
  }, [isReel, reelChatOpen]);

  // Supplement Up Next directly from Supabase `news_items` so personalized recommendations always have rich candidates
  useEffect(() => {
    let cancelled = false;
    fetchNewsItemsPage({
      category: mode === 'ai' ? 'ai' : 'non_ai',
      mediaType: subsection,
      offset: 0,
      limit: 40,
    })
      .then((res) => {
        if (!cancelled && res.articles.length > 0) {
          setSupaRecommendations(res.articles);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mode, subsection]);

  /* --- back button idle auto-hide (3 min) --- */
  const pingActivity = useCallback(() => {
    setBackVisible(true);
    if (idleTimer.current) window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setBackVisible(false), IDLE_MS);
  }, []);

  useEffect(() => {
    pingActivity();
    return () => { if (idleTimer.current) window.clearTimeout(idleTimer.current); };
  }, [pingActivity, currentId]);

  /* --- hardware back walks the media stack before leaving --- */
  useEffect(() => {
    window.history.pushState({ averiaContainer: true }, '');
    const onPop = () => {
      setStack((prev) => {
        if (prev.length > 1) {
          window.history.pushState({ averiaContainer: true }, '');
          return prev.slice(0, -1);
        }
        onClose();
        return prev;
      });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [onClose]);

  const openArticle = useCallback((id: string) => {
    setStack((prev) => [...prev, id]);
    setDrawerOpen(false);
    pingActivity();
  }, [pingActivity]);

  const replaceCurrent = useCallback((id: string) => {
    setStack((prev) => [...prev.slice(0, -1), id]);
  }, []);

  const userProfile = useMemo(
    () => buildUserBehaviorProfile({ likedItems, savedItems, watchHistory }),
    [likedItems, savedItems, watchHistory],
  );

  // Ranked personalized Up Next recommendations (content similarity + user behavior signals)
  const upNext = useMemo(() => {
    if (!current) return [];
    const seen = new Set<string>();
    const combined: MediaNewsArticle[] = [];
    for (const item of [...articles, ...supaRecommendations]) {
      if (!item?.id || seen.has(item.id)) continue;
      if (item.mediaType !== subsection) continue;
      if (mode === 'ai' && item.newsCategory !== 'ai') continue;
      seen.add(item.id);
      combined.push(item);
    }
    return rankUpNextRecommendations({
      candidates: combined,
      current,
      preferredMediaType: subsection,
      profile: userProfile,
    });
  }, [articles, supaRecommendations, current, subsection, mode, userProfile]);

  const reels = useMemo(() => articles.filter((a) => a.mediaType === 'short_video'), [articles]);

  const onShare = useCallback((targetArticle?: MediaNewsArticle) => {
    const target = targetArticle || current;
    const shareUrl = target?.url && target.url !== '#' ? target.url : window.location.href;
    navigator.clipboard.writeText(shareUrl);
    toast.success('Link copied');
  }, [current]);

  /* Drawer horizontal scroll boundary → home infinite pagination */
  const drawerScrollRef = useRef<HTMLDivElement>(null);
  const handleDrawerScroll = useCallback(() => {
    const el = drawerScrollRef.current;
    if (!el || !onLoadMore || loadingMore) return;
    if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 120) onLoadMore(subsection);
  }, [onLoadMore, loadingMore, subsection]);

  const handleSidebarScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (!onLoadMore || loadingMore) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 200) onLoadMore(subsection);
  }, [onLoadMore, loadingMore, subsection]);

  if (!current) return null;

  const ytId = ytIdOf(current);
  const playableMp4Url = !ytId && isPlayableHtml5VideoUrl(current.videoUrl) ? current.videoUrl : undefined;

  const videoFrame = ytId ? (
    <iframe
      key={ytId}
      src={`https://www.youtube.com/embed/${ytId}?autoplay=1&rel=0&modestbranding=1&controls=1&cc_load_policy=1`}
      className="w-full h-full border-0 block"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
      allowFullScreen
      title={current.title}
    />
  ) : playableMp4Url ? (
    <CompactHtml5VideoPlayer src={playableMp4Url} poster={current.urlToImage} title={current.title} />
  ) : (
    <div className="w-full h-full flex items-center justify-center text-muted-foreground text-sm">Media unavailable</div>
  );

  /* ---------------- per-subsection media stage ---------------- */
  const renderStage = () => {
    switch (current.mediaType) {
      case 'long_video':
        return playableMp4Url ? (
          <div className="w-full bg-black lg:bg-transparent lg:px-6 lg:pt-4 block">
            <div className="w-full lg:rounded-2xl overflow-hidden bg-black block">
              {videoFrame}
            </div>
          </div>
        ) : (
          <div className="w-full bg-black lg:bg-transparent lg:px-6 lg:pt-4 block">
            <div className="relative w-full aspect-video lg:max-h-[72dvh] lg:rounded-2xl bg-black overflow-hidden block">
              {videoFrame}
            </div>
          </div>
        );

      case 'image':
        return (
          <div className="w-full overflow-hidden bg-black flex justify-center lg:px-6 lg:pt-4">
            <img
              src={current.urlToImage || '/placeholder.svg'}
              alt={current.title}
              className="w-full max-h-[56dvh] lg:rounded-2xl object-contain bg-black"
              onError={(e) => { (e.target as HTMLImageElement).src = '/placeholder.svg'; }}
            />
          </div>
        );

      case 'audio':
        return (
          <div className="px-4 lg:px-6 pt-4">
            <AudioPlayer article={current} />
          </div>
        );

      case 'url':
        return (
          <div className="px-4 lg:px-6 pt-4">
            <div className="rounded-2xl bg-white/[0.04] p-5 space-y-4">
              <div className="flex items-center gap-3">
                <img
                  src={`https://www.google.com/s2/favicons?domain=${domainOf(current.url)}&sz=64`}
                  alt=""
                  className="h-10 w-10 rounded-lg bg-white/[0.06]"
                />
                <div className="min-w-0">
                  <p className="text-[15px] font-medium truncate">{domainOf(current.url)}</p>
                  <p className="text-[13px] text-muted-foreground truncate">{current.url}</p>
                </div>
              </div>
              <button
                onClick={() => onShare(current)}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-full bg-foreground text-background text-[13px] font-medium"
              >
                <Globe className="h-4 w-4" /> Open Original Source
              </button>
            </div>
          </div>
        );

      case 'text':
      default:
        return null;
    }
  };

  const bodyText = stripHtml(current.content || current.description);

  const watchDetails = (
    <div className="space-y-3.5 px-3.5 sm:px-5 lg:px-6 pt-3.5 pb-6">
      <h1 className="font-heading font-semibold text-[18px] sm:text-[21px] lg:text-[23px] leading-snug tracking-tight">
        {stripHtml(current.title)}
      </h1>
      <InfoStrip article={current} />
      <ActionPills
        liked={isLiked(current)}
        saved={isSaved(current)}
        onLike={() => toggleLike(current)}
        onSave={() => toggleSave(current)}
        onShare={() => onShare(current)}
        onEvidence={() => setShowEvidence(true)}
      />
      <ExecutiveSummary article={current} />
      {(current.mediaType === 'image' || current.mediaType === 'text' || current.mediaType === 'audio') && bodyText && (
        <div className="pt-1">
          <p className="text-[15px] leading-relaxed text-foreground/85 whitespace-pre-line">{bodyText}</p>
        </div>
      )}
    </div>
  );

  const subsectionPills = (
    <div className="flex flex-nowrap gap-1.5 overflow-x-auto scrollbar-hide">
      {SUBSECTIONS.map((s) => {
        const isActive = subsection === s.id;
        return (
          <button
            key={s.id}
            type="button"
            data-compact-pill
            data-active={isActive ? 'true' : undefined}
            aria-pressed={isActive}
            onClick={() => { setSubsection(s.id); pingActivity(); }}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] whitespace-nowrap shrink-0 transition-all active:scale-95 ${
              isActive
                ? '!bg-white !text-black font-semibold shadow-sm'
                : 'bg-white/5 text-zinc-400 font-medium hover:bg-white/10 hover:text-white'
            }`}
          >
            <s.icon className="h-3.5 w-3.5" />
            {s.label}
          </button>
        );
      })}
    </div>
  );

  const watchLabel =
    current.mediaType === 'long_video'
      ? 'Watch'
      : current.mediaType === 'image'
        ? 'Image'
        : current.mediaType === 'audio'
          ? 'Audio'
          : 'Article';

  const playerHeader = (
    <header className="h-11 shrink-0 flex items-center justify-between gap-3 px-3 border-b border-white/[0.06] bg-background/95 backdrop-blur-xl z-20">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onClose(); }}
          className={`h-8 w-8 shrink-0 rounded-full bg-white/[0.08] hover:bg-white/[0.15] active:scale-95 flex items-center justify-center text-foreground transition ${backVisible ? 'opacity-100' : 'opacity-70'}`}
          aria-label="Close player"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <span className="text-[13px] font-medium text-muted-foreground">{watchLabel}</span>
      </div>
      <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white/[0.08] text-foreground/80 shrink-0">
        {mode === 'ai' ? 'AI' : 'Non-AI'}
      </span>
    </header>
  );

  const stage = isReel && reels.length > 0 ? (
    <ReelsFeed
      reels={reels}
      startId={current.id}
      mode={mode}
      isMobile={isMobile}
      chatDockOpen={reelChatOpen}
      onToggleChatDock={() => setReelChatOpen((v) => !v)}
      onClose={onClose}
      onActiveChange={replaceCurrent}
      isLiked={isLiked}
      isSaved={isSaved}
      onLike={toggleLike}
      onSave={toggleSave}
      onEvidence={() => setShowEvidence(true)}
      onShare={onShare}
      onLoadMoreReels={() => onLoadMore?.('short_video')}
      hasMoreReels={hasMoreReels}
      loadingMoreReels={loadingMore}
    />
  ) : null;

  /* ======================= MOBILE ======================= */
  if (isMobile) {
    if (stage) {
      return (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[120] bg-black flex flex-col w-full h-[100dvh] overflow-hidden"
          onClick={pingActivity}
          onTouchStart={pingActivity}
        >
          <div className="relative flex-1 min-w-0 min-h-0 overflow-hidden">{stage}</div>
          <AnimatePresence>
            {showEvidence && <EvidenceDeepDive article={current} onClose={() => setShowEvidence(false)} />}
          </AnimatePresence>
        </motion.div>
      );
    }

    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[120] bg-background flex flex-col w-full h-[100dvh] overflow-hidden"
        onClick={pingActivity}
        onTouchStart={pingActivity}
      >
        {playerHeader}

        {/* Sticky full-bleed 16:9 YouTube-grade player for Long Video so playback stays large & unobstructed */}
        {current.mediaType === 'long_video' && (
          <div className="shrink-0 w-full bg-black border-b border-white/[0.06] block">{renderStage()}</div>
        )}

        <div
          className="flex-1 min-w-0 min-h-0 overflow-y-auto"
          style={{ paddingBottom: drawerOpen ? 'calc(44dvh + 170px)' : '170px' }}
        >
          {current.mediaType !== 'long_video' && renderStage()}
          {watchDetails}
        </div>

        {/* Restored Bottom Swipe-Up "Up Next" Button/Drawer for Long Video, Image & Text (NOT Reels), cleanly above bottom chat dock */}
        <motion.div
          initial={{ height: 46 }}
          animate={{ height: drawerOpen ? '44dvh' : 46 }}
          transition={{ type: 'spring', stiffness: 320, damping: 34 }}
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={0.2}
          onDragEnd={(_, info) => {
            if (info.offset.y > 40) setDrawerOpen(false);
            if (info.offset.y < -40) setDrawerOpen(true);
          }}
          onTouchStart={(e) => {
            drawerTouchStartY.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchEnd={(e) => {
            if (drawerTouchStartY.current === null) return;
            const endY = e.changedTouches[0]?.clientY;
            if (typeof endY === 'number') {
              const delta = drawerTouchStartY.current - endY;
              if (delta > 28) setDrawerOpen(true);
              else if (delta < -28) setDrawerOpen(false);
            }
            drawerTouchStartY.current = null;
          }}
          className="fixed inset-x-2.5 bottom-[calc(max(0.625rem,env(safe-area-inset-bottom))+96px)] z-[136] rounded-2xl border border-white/[0.18] bg-[#14141d]/95 backdrop-blur-2xl shadow-2xl flex flex-col overflow-hidden"
        >
          <button
            type="button"
            data-compact-pill
            data-active={drawerOpen ? 'true' : undefined}
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen((o) => !o)}
            className={`w-full h-[46px] shrink-0 px-4 flex items-center justify-between gap-2 transition ${
              drawerOpen
                ? 'bg-white text-black font-semibold !bg-white !text-black'
                : 'bg-[#1c1c28]/95 text-white hover:bg-[#242434]'
            }`}
            aria-label="Toggle up next"
          >
            <span className="text-[12px] font-semibold">
              {drawerOpen ? 'Up Next · Tap or swipe down' : `Up Next (${upNext.length}) · Swipe up`}
            </span>
            <span
              className={`h-1.5 w-8 rounded-full shrink-0 ${
                drawerOpen ? 'bg-black/35' : 'bg-white/45'
              }`}
            />
          </button>

          {drawerOpen && (
            <>
              <div className="px-3.5 py-2 shrink-0 border-b border-white/[0.06]">{subsectionPills}</div>
              <div
                ref={drawerScrollRef}
                onScroll={handleDrawerScroll}
                className="flex-1 min-h-0 px-3.5 pb-4 pt-2 flex gap-3 overflow-x-auto scrollbar-hide items-start"
              >
                {upNext.map((a) => (
                  <div key={a.id} className="w-72 shrink-0">
                    <NewsMediaCard article={a} onOpen={() => openArticle(a.id)} />
                  </div>
                ))}
                <div className="flex items-center justify-center w-16 h-32 shrink-0">
                  {(loadingMore || upNext.length > 0) && (
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  )}
                </div>
              </div>
            </>
          )}
        </motion.div>

        <AnimatePresence>
          {showEvidence && <EvidenceDeepDive article={current} onClose={() => setShowEvidence(false)} />}
        </AnimatePresence>
      </motion.div>
    );
  }

  /* ======================= DESKTOP ======================= */
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className={`fixed inset-0 z-[120] flex flex-col w-full h-[100dvh] overflow-hidden ${stage ? 'bg-black' : 'bg-background'}`}
      onMouseMove={pingActivity}
    >
      {!stage && playerHeader}

      <div className="flex-1 min-w-0 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 overflow-hidden">
          {stage ? (
            stage
          ) : (
            <div className="h-full overflow-y-auto pb-32">
              {renderStage()}
              {watchDetails}
            </div>
          )}
        </div>

        <aside className="hidden lg:flex flex-col shrink-0 border-l border-white/[0.06] bg-background/95 min-h-0 w-[330px] xl:w-[360px]">
          <div className="px-3 pt-3 pb-2.5 bg-background/85 backdrop-blur-xl z-10 space-y-2.5 shrink-0 border-b border-white/[0.05]">
            <div className="flex items-center justify-between px-1">
              <p className="text-[13px] font-semibold">
                Up Next · {mode === 'ai' ? 'AI' : 'Non-AI'}
              </p>
              <span className="text-[10.5px] text-muted-foreground">For You</span>
            </div>
            {subsectionPills}
          </div>
          <div onScroll={handleSidebarScroll} className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
            {upNext.map((a) => (
              <NewsMediaCard key={a.id} article={a} onOpen={() => openArticle(a.id)} />
            ))}
            <div className="flex justify-center py-4">
              {(loadingMore || upNext.length > 0) && (
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              )}
            </div>
          </div>
        </aside>
      </div>

      <AnimatePresence>
        {showEvidence && <EvidenceDeepDive article={current} onClose={() => setShowEvidence(false)} />}
      </AnimatePresence>
    </motion.div>
  );
}

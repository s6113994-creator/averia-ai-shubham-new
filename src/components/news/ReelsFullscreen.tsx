import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Heart, Bookmark, Share2, Search, Loader2, Play, Home } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { EvidenceDeepDive } from './EvidenceDeepDive';
import { FeedSwitcherBar, type FeedTab } from './FeedSwitcherBar';
import { useMediaPlayer } from '@/contexts/MediaPlayerContext';
import { useUserNewsActivity } from '@/hooks/useUserNewsActivity';
import type { MediaNewsArticle } from '@/types/news-media';
import { stripHtml } from '@/lib/text';
import {
  extractYouTubeId,
  isPlayableHtml5VideoUrl,
  isArticlePlayable,
  markVideoIdBlocked,
  parseYouTubePostMessageError,
} from '@/lib/playableMedia';

interface ReelsFullscreenProps {
  articles: MediaNewsArticle[];
  initialIndex: number;
  onClose: () => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
  onSwitchFeed?: (tab: FeedTab) => void;
}

const SNAP_RELEASE_MS = 420;
const SCROLL_SETTLE_MS = 120;
const WHEEL_THRESHOLD = 24;

function getViewportHeight() {
  return window.visualViewport?.height ?? window.innerHeight;
}

export function ReelsFullscreen({ articles, initialIndex, onClose, onLoadMore, hasMore, onSwitchFeed }: ReelsFullscreenProps) {
  const navigate = useNavigate();
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const { isLiked, isSaved, toggleLike: toggleLikeActivity, toggleSave, recordWatch } = useUserNewsActivity();
  const [showEvidence, setShowEvidence] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { requestPlay } = useMediaPlayer();
  const isScrollingRef = useRef(false);
  const isWheelNavigatingRef = useRef(false);
  const currentIndexRef = useRef(initialIndex);

  const current = articles[currentIndex];
  const ytId = current?.videoId || extractYouTubeId(current?.videoUrl) || extractYouTubeId(current?.url);
  const [readyIds, setReadyIds] = useState<Record<string, boolean>>({});
  const muted = false;
  const iframeRefsMap = useRef<Record<string, HTMLIFrameElement | null>>({});

  useEffect(() => {
    if (!current?.id || readyIds[current.id]) return;
    const t = window.setTimeout(() => {
      setReadyIds((prev) => (prev[current.id] ? prev : { ...prev, [current.id]: true }));
    }, 650);
    return () => window.clearTimeout(t);
  }, [current?.id, readyIds]);

  // Pre-warmed play/pause control on adjacent slides
  useEffect(() => {
    articles.forEach((a, idx) => {
      if (Math.abs(idx - currentIndex) > 2) return;
      const win = iframeRefsMap.current[a.id]?.contentWindow;
      if (!win) return;
      try {
        if (idx === currentIndex) {
          win.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
          win.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), '*');
          win.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [100] }), '*');
        } else {
          win.postMessage(JSON.stringify({ event: 'command', func: 'mute', args: [] }), '*');
          win.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*');
        }
      } catch {
        // ignore
      }
    });
  }, [currentIndex, articles]);

  const scrollToIndex = useCallback((idx: number, behavior: ScrollBehavior = 'smooth') => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const viewportHeight = getViewportHeight();
    isScrollingRef.current = true;
    container.scrollTo({ top: idx * viewportHeight, behavior });
    window.setTimeout(() => {
      isScrollingRef.current = false;
    }, SNAP_RELEASE_MS);

    setCurrentIndex(idx);
  }, []);

  // Listen for embed-disabled errors (101/150/100) and auto-skip to next playable reel
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const parsed = parseYouTubePostMessageError(e.data);
      if (!parsed) return;
      const blockedVid = parsed.videoId || ytId;
      if (blockedVid) markVideoIdBlocked(blockedVid);
      if (!parsed.videoId || parsed.videoId === ytId) {
        const nextIdx = articles.findIndex((a, i) => i > currentIndex && isArticlePlayable(a));
        if (nextIdx >= 0) scrollToIndex(nextIdx, 'smooth');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [articles, currentIndex, ytId, scrollToIndex]);

  useEffect(() => {
    const start = Math.max(0, currentIndex - 2);
    const end = Math.min(articles.length, currentIndex + 6);
    for (let i = start; i < end; i++) {
      const a = articles[i];
      if (!a) continue;
      const vid = a.videoId || extractYouTubeId(a.url);
      const poster = a.urlToImage || (vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : '');
      if (poster) {
        const img = new Image();
        img.src = poster;
      }
    }
  }, [currentIndex, articles]);

  useEffect(() => {
    currentIndexRef.current = currentIndex;
    if (current) recordWatch(current);
  }, [currentIndex, current, recordWatch]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('averia:collapse-sidebar'));
    if (ytId) requestPlay(`reel-${ytId}`);
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, [ytId, requestPlay]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowDown') scrollToIndex(Math.min(currentIndexRef.current + 1, articles.length - 1));
      if (e.key === 'ArrowUp') scrollToIndex(Math.max(currentIndexRef.current - 1, 0));
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [articles.length, onClose, scrollToIndex]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    let timeout: number | undefined;

    const handleScroll = () => {
      if (isScrollingRef.current) return;
      if (timeout !== undefined) window.clearTimeout(timeout);
      timeout = window.setTimeout(() => {
        const h = getViewportHeight();
        if (!h) return;
        const rawIndex = Math.round(container.scrollTop / h);
        const bounded = Math.max(0, Math.min(rawIndex, articles.length - 1));
        const prev = currentIndexRef.current;
        const nextIndex = Math.abs(bounded - prev) > 1 ? prev + Math.sign(bounded - prev) : bounded;

        if (nextIndex !== prev) {
          scrollToIndex(nextIndex, 'smooth');
        } else {
          setCurrentIndex(nextIndex);
        }

        if (nextIndex >= articles.length - 4 && onLoadMore && hasMore !== false) {
          onLoadMore();
        }
      }, SCROLL_SETTLE_MS);
    };

    const handleWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < WHEEL_THRESHOLD || isScrollingRef.current || isWheelNavigatingRef.current) return;
      e.preventDefault();
      isWheelNavigatingRef.current = true;
      const direction = e.deltaY > 0 ? 1 : -1;
      const nextIndex = Math.max(0, Math.min(currentIndexRef.current + direction, articles.length - 1));
      scrollToIndex(nextIndex, 'smooth');
      window.setTimeout(() => { isWheelNavigatingRef.current = false; }, SNAP_RELEASE_MS);
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      container.removeEventListener('scroll', handleScroll);
      container.removeEventListener('wheel', handleWheel);
      clearTimeout(timeout);
    };
  }, [articles.length, hasMore, onLoadMore, scrollToIndex]);

  useEffect(() => {
    scrollToIndex(initialIndex, 'auto');
  }, [initialIndex, scrollToIndex]);

  const toggleLike = () => {
    if (current) toggleLikeActivity(current);
  };

  const handleHomeClick = useCallback(() => {
    onClose();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [onClose]);

  const handleFeedSwitch = useCallback((tab: FeedTab) => {
    if (tab === 'reels') return;
    if (tab === 'community') {
      onClose();
      navigate('/social');
      return;
    }
    if (tab === 'ai_chat') {
      onClose();
      navigate('/chat');
      return;
    }
    onSwitchFeed?.(tab);
    onClose();
  }, [onClose, onSwitchFeed, navigate]);

  if (!current) return null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-black"
    >
      {/* Top-left: Home + Close */}
      <div className="absolute top-4 left-4 z-[60] flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={handleHomeClick} className="text-white bg-black/40 backdrop-blur-sm hover:bg-black/60" title="Home">
          <Home className="h-5 w-5" />
        </Button>
        <Button variant="ghost" size="icon" onClick={onClose} className="text-white bg-black/40 backdrop-blur-sm hover:bg-black/60">
          <X className="h-5 w-5" />
        </Button>
      </div>

      {/* Vertical scroll-snap container */}
      <div
        ref={scrollContainerRef}
        className="h-full w-full"
        style={{
          overflowY: 'scroll',
          overflowX: 'hidden',
          scrollSnapType: 'y mandatory',
          scrollSnapStop: 'always',
          scrollbarWidth: 'none',
          WebkitOverflowScrolling: 'touch',
          overscrollBehaviorY: 'contain',
          paddingBottom: onSwitchFeed ? '52px' : undefined,
        }}
      >
        {articles.map((article, idx) => {
          const id = article.videoId || extractYouTubeId(article.videoUrl) || extractYouTubeId(article.url);
          const directMp4 = !id && isPlayableHtml5VideoUrl(article.videoUrl) ? article.videoUrl : undefined;
          const isActive = idx === currentIndex;

          return (
            <div
              key={article.id}
              className="relative w-full h-[100dvh]"
              style={{ scrollSnapAlign: 'start', scrollSnapStop: 'always' }}
            >
              <div className="absolute inset-0 flex items-center justify-center bg-black">
                <div
                  className="relative overflow-hidden bg-black w-full h-full md:w-auto md:h-[calc(100dvh-1.5rem)] md:aspect-[9/16] md:rounded-2xl"
                >
                  {!readyIds[article.id] && (article.urlToImage || id) && (
                    <img
                      src={article.urlToImage || `https://i.ytimg.com/vi/${id}/hq720.jpg`}
                      alt={article.title}
                      className="absolute inset-0 h-full w-full object-cover bg-black"
                      loading={Math.abs(idx - currentIndex) <= 2 ? 'eager' : 'lazy'}
                    />
                  )}

                  {directMp4 && Math.abs(idx - currentIndex) <= 1 ? (
                    <video
                      src={directMp4}
                      poster={article.urlToImage || undefined}
                      autoPlay={isActive}
                      muted={muted}
                      loop
                      playsInline
                      preload="auto"
                      className="absolute inset-0 h-full w-full object-cover bg-black"
                      onLoadedData={() => setReadyIds((prev) => ({ ...prev, [article.id]: true }))}
                      onCanPlay={() => setReadyIds((prev) => ({ ...prev, [article.id]: true }))}
                    />
                  ) : id && Math.abs(idx - currentIndex) <= 1 ? (
                    <iframe
                      ref={(el) => { iframeRefsMap.current[article.id] = el; }}
                      src={`https://www.youtube.com/embed/${id}?autoplay=${idx === initialIndex ? 1 : 0}&mute=${idx === initialIndex ? 0 : 1}&enablejsapi=1&loop=1&playlist=${id}&controls=0&modestbranding=1&iv_load_policy=3&rel=0&playsinline=1&vq=hd1080`}
                      className="absolute inset-0 h-full w-full bg-black border-0 block scale-[1.02]"
                      allow="autoplay; encrypted-media; accelerometer; clipboard-write; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                      title={stripHtml(article.title)}
                      onLoad={() => {
                        setReadyIds((prev) => ({ ...prev, [article.id]: true }));
                        try {
                          const win = iframeRefsMap.current[article.id]?.contentWindow;
                          win?.postMessage(JSON.stringify({ event: 'listening' }), '*');
                          if (isActive) {
                            win?.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
                            win?.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), '*');
                            win?.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [100] }), '*');
                          }
                        } catch {
                          // ignore
                        }
                      }}
                    />
                  ) : null}

                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />

                  {isActive && (
                    <div className="absolute bottom-6 right-3 z-30 flex flex-col items-center gap-4">
                      <button onClick={() => toggleLikeActivity(article)} className="group flex flex-col items-center gap-1">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-black/30 backdrop-blur-sm transition-colors group-hover:bg-black/50">
                          <Heart className={`h-5 w-5 ${isLiked(article) ? 'fill-red-500 text-red-500' : 'text-white'}`} />
                        </div>
                        <span className="text-[10px] font-medium text-white/80">Like</span>
                      </button>
                      <button onClick={() => toggleSave(article)} className="group flex flex-col items-center gap-1">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-black/30 backdrop-blur-sm transition-colors group-hover:bg-black/50">
                          <Bookmark className={`h-5 w-5 ${isSaved(article) ? 'fill-white text-white' : 'text-white'}`} />
                        </div>
                        <span className="text-[10px] font-medium text-white/80">Save</span>
                      </button>
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(article.url && article.url !== '#' ? article.url : window.location.href);
                          toast.success('Link copied');
                        }}
                        className="group flex flex-col items-center gap-1"
                      >
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-black/30 backdrop-blur-sm transition-colors group-hover:bg-black/50">
                          <Share2 className="h-5 w-5 text-white" />
                        </div>
                        <span className="text-[10px] font-medium text-white/80">Share</span>
                      </button>
                      <button onClick={() => setShowEvidence(true)} className="group flex flex-col items-center gap-1">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-black/30 backdrop-blur-sm transition-colors group-hover:bg-black/50">
                          <Search className="h-5 w-5 text-white" />
                        </div>
                        <span className="text-[10px] font-medium text-white/80">Evidence</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {hasMore && (
          <div className="flex items-center justify-center py-10" style={{ height: '80px', scrollSnapAlign: 'none' }}>
            <Loader2 className="h-6 w-6 animate-spin text-white/60" />
          </div>
        )}
      </div>

      {onSwitchFeed && <FeedSwitcherBar active="reels" onChange={handleFeedSwitch} />}

      <AnimatePresence>
        {showEvidence && <EvidenceDeepDive article={current} onClose={() => setShowEvidence(false)} />}
      </AnimatePresence>
    </motion.div>
  );
}

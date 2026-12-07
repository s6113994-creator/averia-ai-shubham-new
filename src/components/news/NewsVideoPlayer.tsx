import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Play, Clock, Heart, Bookmark, Share2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { VerifiedBadge } from './VerifiedBadge';
import { TrustScoreBadge } from './TrustScoreBadge';
import { CinemaPlayer } from './CinemaPlayer';
import { EvidenceDeepDive } from './EvidenceDeepDive';
import { emitNewsDragStart, emitNewsDragEnd } from './NewsMediaCard';
import { useUserNewsActivity } from '@/hooks/useUserNewsActivity';
import type { MediaNewsArticle } from '@/types/news-media';
import type { FeedTab } from './FeedSwitcherBar';
import { formatNewsDate, displayTrustScore } from '@/lib/date';

interface NewsVideoPlayerProps {
  articles: MediaNewsArticle[];
  onLoadMore?: () => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onSwitchFeed?: (tab: FeedTab) => void;
  onOpen?: (article: MediaNewsArticle) => void;
}

function VideoCard({ article, onClick }: { article: MediaNewsArticle; onClick: () => void }) {
  const { isLiked, isSaved, toggleLike, toggleSave } = useUserNewsActivity();
  const [showEvidence, setShowEvidence] = useState(false);
  const liked = isLiked(article);
  const saved = isSaved(article);

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        draggable
        onDragStart={(e) => emitNewsDragStart(article, e as unknown as React.DragEvent)}
        onDragEnd={emitNewsDragEnd}
        className="glass-card rounded-xl overflow-hidden group cursor-pointer flex flex-col"
        onClick={onClick}
      >
        <div className="relative aspect-video bg-secondary">
          {/* Source indicator dot - MANDATORY */}
          <div
            className={`absolute top-2 right-2 z-20 h-2.5 w-2.5 rounded-full border border-background/50 ${
              article._source === 'live' ? 'bg-green-500' : 'bg-purple-500'
            }`}
            title={article._source === 'live' ? 'Live (API)' : 'Archived (Database)'}
          />
          {article.urlToImage ? (
            <img
              src={article.urlToImage}
              alt={article.title}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              loading="lazy"
              onError={(e) => { (e.target as HTMLImageElement).src = '/placeholder.svg'; }}
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-secondary to-card flex items-center justify-center">
              <Play className="h-12 w-12 text-muted-foreground" />
            </div>
          )}
          <div className="absolute inset-0 bg-background/20 flex items-center justify-center group-hover:bg-background/40 transition-colors">
            <div className="h-14 w-14 rounded-full bg-primary/90 flex items-center justify-center hover:bg-primary transition-colors glow-primary">
              <Play className="h-7 w-7 text-primary-foreground ml-1" />
            </div>
          </div>
          <div className="absolute bottom-2 right-2 flex items-center gap-1 px-2 py-0.5 bg-background/80 rounded text-xs text-foreground backdrop-blur-sm">
            <Clock className="h-3 w-3" />
            <span>Video</span>
          </div>
        </div>

        <div className="p-3 flex-1 flex flex-col">
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mb-1.5 flex-wrap">
            <span className="font-medium text-primary truncate max-w-[110px]">{article.source.name}</span>
            <span>•</span>
            <span>{formatNewsDate(article.publishedAt)}</span>
            <VerifiedBadge isAi={article.newsCategory === 'ai'} />
            <TrustScoreBadge score={displayTrustScore(article)} />
          </div>
          <h3 className="font-heading font-semibold text-sm leading-snug line-clamp-2 mb-1 group-hover:text-primary transition-colors">
            {article.title}
          </h3>
          <p className="text-xs text-muted-foreground line-clamp-1 mb-2.5">{article.description}</p>

          <div className="flex items-center gap-1 mt-auto" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              data-compact-pill
              data-preserve-global-button
              aria-pressed={liked}
              onClick={() => toggleLike(article)}
              title={liked ? 'Unlike' : 'Like'}
              className={`inline-flex items-center justify-center h-7 w-7 rounded-full shrink-0 transition active:scale-95 ${
                liked
                  ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                  : 'bg-white/[0.06] text-zinc-400 hover:bg-white/[0.12] hover:text-white'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              data-compact-pill
              data-active={saved ? 'true' : undefined}
              aria-pressed={saved}
              onClick={() => toggleSave(article)}
              title={saved ? 'Remove from Saved' : 'Save'}
              className={`inline-flex items-center justify-center h-7 w-7 rounded-full shrink-0 transition active:scale-95 ${
                saved
                  ? '!bg-white !text-black shadow-sm'
                  : 'bg-white/[0.06] text-zinc-400 hover:bg-white/[0.12] hover:text-white'
              }`}
            >
              <Bookmark className={`h-3.5 w-3.5 ${saved ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              data-compact-pill
              onClick={() => {
                navigator.clipboard.writeText(article.url && article.url !== '#' ? article.url : window.location.href);
                toast.success('Link copied');
              }}
              title="Share link"
              className="inline-flex items-center justify-center h-7 w-7 rounded-full shrink-0 bg-white/[0.06] text-zinc-400 hover:bg-white/[0.12] hover:text-white transition active:scale-95"
            >
              <Share2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-compact-pill
              onClick={() => setShowEvidence(true)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 h-7 px-2.5 rounded-full text-[11px] font-medium bg-white/[0.06] text-foreground/90 hover:bg-white/[0.12] transition active:scale-95 truncate"
            >
              <Search className="h-3 w-3 shrink-0" />
              <span className="truncate">View AI Evidence</span>
            </button>
          </div>
        </div>
      </motion.div>

      <AnimatePresence>
        {showEvidence && <EvidenceDeepDive article={article} onClose={() => setShowEvidence(false)} />}
      </AnimatePresence>
    </>
  );
}

export function NewsVideoPlayer({ articles, onLoadMore, hasMore, loadingMore, onSwitchFeed, onOpen }: NewsVideoPlayerProps) {
  const [cinemaIndex, setCinemaIndex] = useState<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!onLoadMore || !hasMore || loadingMore) return;
    const grid = gridRef.current;
    if (!grid) return;

    const lastCard = grid.lastElementChild;
    if (!lastCard) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loadingMore) {
          onLoadMore();
        }
      },
      { threshold: 0.05, rootMargin: '220px 0px' },
    );

    observer.observe(lastCard);
    return () => observer.disconnect();
  }, [articles.length, onLoadMore, hasMore, loadingMore]);

  if (articles.length === 0) {
    return (
      <div className="flex items-center justify-center h-48 glass-card rounded-xl">
        <p className="text-muted-foreground">No video content available</p>
      </div>
    );
  }

  return (
    <div>
      <div ref={gridRef} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {articles.map((article, i) => (
          <VideoCard key={article.id} article={article} onClick={() => (onOpen ? onOpen(article) : setCinemaIndex(i))} />
        ))}
      </div>
      {hasMore && onLoadMore && (
        <div className="flex justify-center mt-6">
          <Button variant="outline" onClick={onLoadMore} className="gap-2">
            Load More Videos
          </Button>
        </div>
      )}

      <AnimatePresence>
        {cinemaIndex !== null && (
          <CinemaPlayer
            articles={articles}
            initialIndex={cinemaIndex}
            onClose={() => setCinemaIndex(null)}
            onLoadMore={onLoadMore}
            hasMore={hasMore}
            loadingMore={loadingMore}
            onSwitchFeed={onSwitchFeed}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

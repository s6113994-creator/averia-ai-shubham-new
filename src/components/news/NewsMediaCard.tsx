import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bookmark, Heart, Share2,
  Image as ImageIcon, FileText, Headphones, Link as LinkIcon,
  XCircle, Play, Search,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { VerificationBadge } from './VerificationBadge';
import { TrustScoreBadge } from './TrustScoreBadge';
import { EvidenceDeepDive } from './EvidenceDeepDive';
import { useUserNewsActivity } from '@/hooks/useUserNewsActivity';
import type { MediaNewsArticle } from '@/types/news-media';
import { formatNewsDate, displayTrustScore } from '@/lib/date';
import { stripHtml } from '@/lib/text';

export function emitNewsDragStart(article: MediaNewsArticle, e: React.DragEvent) {
  try {
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('application/x-averia-news', JSON.stringify(article));
    e.dataTransfer.setData('text/plain', `${article.title}${article.url ? `\n${article.url}` : ''}`);
    window.dispatchEvent(new CustomEvent('averia:news-drag-state', { detail: { dragging: true, article } }));
  } catch {
    // ignore
  }
}

export function emitNewsDragEnd() {
  window.dispatchEvent(new CustomEvent('averia:news-drag-state', { detail: { dragging: false } }));
}


/** Check if a date string falls within the last 24 hours */
function isWithin24Hours(dateStr: string | undefined): boolean {
  if (!dateStr) return false;
  const d = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  return diffMs >= 0 && diffMs < 24 * 60 * 60 * 1000;
}

interface NewsMediaCardProps {
  article: MediaNewsArticle;
  onSave?: () => void;
  onVerify?: () => void;
  isSaved?: boolean;
  isVerifying?: boolean;
  onOpen?: () => void;
  /** `compact` renders the dense horizontal card reused inside the Up-Next drawer. */
  variant?: 'default' | 'compact';
}


function MediaBadge({ type }: { type: string }) {
  const config: Record<string, { icon: React.ReactNode; label: string; className: string }> = {
    image: { icon: <ImageIcon className="h-3 w-3" />, label: 'Image', className: 'bg-white/[0.08] text-foreground/90' },
    text: { icon: <FileText className="h-3 w-3" />, label: 'Text', className: 'bg-white/[0.08] text-foreground/90' },
    audio: { icon: <Headphones className="h-3 w-3" />, label: 'Audio', className: 'bg-white/[0.08] text-foreground/90' },
    url: { icon: <LinkIcon className="h-3 w-3" />, label: 'URL', className: 'bg-white/[0.08] text-foreground/90' },
  };

  const c = config[type] || config.text;

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-medium rounded-full ${c.className}`}>
      {c.icon}
      {c.label}
    </span>
  );
}

export function NewsMediaCard({ article, onSave, isSaved: savedOverride, onOpen, variant = 'default' }: NewsMediaCardProps) {
  const navigate = useNavigate();
  const [showEvidence, setShowEvidence] = useState(false);
  const { isLiked, isSaved, toggleLike, toggleSave } = useUserNewsActivity();

  const liked = isLiked(article);
  const saved = savedOverride ?? isSaved(article);

  const handleCardClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (onOpen) { onOpen(); return; }
    navigate('/article', { state: { article } });
  };

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const shareUrl = article.url && article.url !== '#' ? article.url : window.location.href;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success('Link copied');
    } catch {
      toast.error('Could not copy link');
    }
  };

  const handleLike = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggleLike(article);
  };

  const handleSave = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onSave) onSave();
    else toggleSave(article);
  };

  if (variant === 'compact') {
    return (
      <article
        draggable
        onDragStart={(e) => emitNewsDragStart(article, e)}
        onDragEnd={emitNewsDragEnd}
        onClick={handleCardClick}
        className="w-full flex gap-3 p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] transition cursor-pointer"
      >
        <div className="relative w-24 h-16 rounded-lg overflow-hidden bg-white/[0.06] shrink-0">
          {article.urlToImage ? (
            <img
              src={article.urlToImage}
              alt=""
              loading="lazy"
              className="w-full h-full object-cover"
              onError={(e) => { (e.target as HTMLImageElement).src = '/placeholder.svg'; }}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Play className="h-4 w-4 text-muted-foreground" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-snug line-clamp-2 font-medium">{stripHtml(article.title)}</p>
          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
            <span className="text-[11px] text-muted-foreground truncate max-w-[90px]">{article.source.name}</span>
            <VerificationBadge score={displayTrustScore(article)} debunked={article.isDebunked} />
            <TrustScoreBadge score={displayTrustScore(article)} />
          </div>
        </div>
      </article>
    );
  }



  return (
    <motion.article
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      draggable
      onDragStart={(e) => emitNewsDragStart(article, e as unknown as React.DragEvent)}
      onDragEnd={emitNewsDragEnd}
      className="glass-card rounded-xl overflow-hidden hover:bg-white/[0.08] transition-all group relative cursor-pointer flex flex-col"
      onClick={handleCardClick}
    >
      {/* Source indicator dot - Green = today's data, Purple = historical */}
      <div
        className={`absolute top-2 right-2 z-20 h-2 w-2 rounded-full border border-background/50 ${
          isWithin24Hours(article._fetchedAt || article.publishedAt)
            ? 'bg-green-500 animate-[pulse-glow_2s_ease-in-out_infinite]'
            : 'bg-purple-500'
        }`}
        title={isWithin24Hours(article._fetchedAt || article.publishedAt) ? '🟢 Live (< 24h)' : '🟣 Archived'}
      />
      {article.isDebunked && (
        <div className="absolute top-2 right-6 z-10">
          <span className="debunked-badge flex items-center gap-1 text-[10px] px-2 py-0.5">
            <XCircle className="h-3 w-3" />
            DEBUNKED
          </span>
        </div>
      )}

      {article.mediaType === 'image' && article.urlToImage && (
        <div className="relative aspect-video max-h-40 overflow-hidden bg-secondary/40">
          <img
            src={article.urlToImage}
            alt={article.title}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            loading="lazy"
            onError={(e) => {
              (e.target as HTMLImageElement).src = '/placeholder.svg';
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-background/80 to-transparent" />
          {article.isDebunked && (
            <div className="absolute inset-0 bg-destructive/10" />
          )}
        </div>
      )}

      {(article.mediaType === 'long_video' || article.mediaType === 'short_video') && article.urlToImage && (
        <div className={`relative overflow-hidden bg-secondary/40 ${article.mediaType === 'short_video' ? 'aspect-[9/14] max-h-56' : 'aspect-video max-h-40'}`}>
          <img
            src={article.urlToImage}
            alt={article.title}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            loading="lazy"
            onError={(e) => {
              (e.target as HTMLImageElement).src = '/placeholder.svg';
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-background/80 to-transparent" />
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="h-10 w-10 rounded-full bg-primary/85 flex items-center justify-center backdrop-blur-sm">
              <Play className="h-5 w-5 text-primary-foreground ml-0.5" />
            </div>
          </div>
        </div>
      )}

      {article.mediaType === 'audio' && (
        <div className="h-24 bg-gradient-to-br from-primary/10 to-accent/10 flex items-center justify-center">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-full bg-primary/20 flex items-center justify-center">
              <Headphones className="h-5 w-5 text-primary" />
            </div>
            <div className="flex gap-0.5">
              {[...Array(16)].map((_, i) => (
                <div
                  key={i}
                  className="w-1 bg-primary/40 rounded-full"
                  style={{ height: `${((i * 7) % 18) + 6}px` }}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="p-3.5 flex-1 flex flex-col">
        <div className="flex items-center gap-1.5 mb-2 flex-wrap text-[11px] text-muted-foreground">
          <MediaBadge type={article.mediaType} />
          <span className="truncate max-w-[110px] font-medium text-foreground/80">{article.source.name}</span>
          <span>•</span>
          <span>{formatNewsDate(article.publishedAt)}</span>
          <VerificationBadge score={displayTrustScore(article)} debunked={article.isDebunked} />
          <TrustScoreBadge score={displayTrustScore(article)} />
        </div>

        <h3 className={`font-heading font-semibold text-[15px] leading-snug mb-1.5 line-clamp-2 group-hover:text-primary transition-colors ${article.isDebunked ? 'text-destructive/80' : ''}`}>
          {stripHtml(article.title)}
        </h3>

        <p className="text-[12.5px] text-muted-foreground line-clamp-2 mb-3">
          {stripHtml(article.description)}
        </p>

        <div className="flex items-center gap-1 mt-auto pt-1" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            data-compact-pill
            data-preserve-global-button
            aria-pressed={liked}
            onClick={handleLike}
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
            onClick={handleSave}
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
            onClick={handleShare}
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

      <AnimatePresence>
        {showEvidence && (
          <EvidenceDeepDive article={article} onClose={() => setShowEvidence(false)} />
        )}
      </AnimatePresence>
    </motion.article>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Film, Smartphone, Image as ImageIcon, FileText, Plus, Trash2,
  ExternalLink, Cpu, ShieldCheck, Loader2, Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CreateNewsModal } from '@/components/news/CreateNewsModal';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { fetchUserUploadedNews } from '@/lib/newsFeedClient';
import { formatNewsDate } from '@/lib/date';
import type { MediaNewsArticle } from '@/types/news-media';
import { toast } from 'sonner';

type SubFilter = 'all' | 'long_video' | 'short_video' | 'image' | 'text';

const SUBSECTIONS: Array<{ id: Exclude<SubFilter, 'all'>; label: string; icon: typeof Film }> = [
  { id: 'long_video', label: 'Long Video', icon: Film },
  { id: 'short_video', label: 'Reels', icon: Smartphone },
  { id: 'image', label: 'Image', icon: ImageIcon },
  { id: 'text', label: 'Text', icon: FileText },
];

interface UserUploadedContentGridProps {
  userId?: string;
  readOnly?: boolean;
  heading?: string;
  subtitle?: string;
}

export function UserUploadedContentGrid({
  userId,
  readOnly = false,
  heading = 'Your Content',
  subtitle = 'Verified videos, reels, images, and stories you uploaded across Averia News.',
}: UserUploadedContentGridProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const targetUserId = userId || user?.id;

  const [items, setItems] = useState<MediaNewsArticle[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<SubFilter>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadContent = useCallback(async () => {
    if (!targetUserId) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const rows = await fetchUserUploadedNews({ userId: targetUserId, limit: 120 });
      setItems(rows);
    } finally {
      setLoading(false);
    }
  }, [targetUserId]);

  useEffect(() => {
    loadContent();
  }, [loadContent]);

  useEffect(() => {
    const onCreated = (e: Event) => {
      const detail = (e as CustomEvent<MediaNewsArticle | { article?: MediaNewsArticle }>).detail;
      const created = detail && 'article' in detail ? detail.article : (detail as MediaNewsArticle | undefined);
      if (created && created.id) {
        setItems((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
      } else {
        loadContent();
      }
    };
    window.addEventListener('averia:user-content-created', onCreated);
    return () => window.removeEventListener('averia:user-content-created', onCreated);
  }, [loadContent]);

  const counts = useMemo(() => {
    const map: Record<SubFilter, number> = {
      all: items.length,
      long_video: 0,
      short_video: 0,
      image: 0,
      text: 0,
    };
    for (const item of items) {
      if (item.mediaType === 'long_video' || item.mediaType === 'short_video' || item.mediaType === 'image' || item.mediaType === 'text') {
        map[item.mediaType] += 1;
      } else {
        map.text += 1;
      }
    }
    return map;
  }, [items]);

  const groupedSections = useMemo(() => {
    const activeDefs = filter === 'all' ? SUBSECTIONS : SUBSECTIONS.filter((s) => s.id === filter);
    return activeDefs
      .map((sec) => ({
        ...sec,
        rows: items.filter((item) => {
          const mt = item.mediaType === 'long_video' || item.mediaType === 'short_video' || item.mediaType === 'image'
            ? item.mediaType
            : 'text';
          return mt === sec.id;
        }),
      }))
      .filter((sec) => filter !== 'all' || sec.rows.length > 0);
  }, [filter, items]);

  const handleDelete = async (e: React.MouseEvent, article: MediaNewsArticle) => {
    e.stopPropagation();
    if (!user || readOnly) return;
    setDeletingId(article.id);
    try {
      const { error } = await (supabase as any)
        .from('user_data')
        .delete()
        .eq('id', article.id)
        .eq('user_id', user.id);
      if (error) throw error;
      setItems((prev) => prev.filter((item) => item.id !== article.id));
      toast.success('Removed from your content');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete content');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg sm:text-xl font-bold">{heading}</h2>
          <p className="text-xs sm:text-sm text-muted-foreground">{subtitle}</p>
        </div>
        {!readOnly && (
          <Button
            size="sm"
            onClick={() => setCreateOpen(true)}
            className="gap-1.5 rounded-full !bg-white !text-black hover:!bg-white/90 font-semibold shrink-0"
          >
            <Plus className="h-4 w-4" />
            Upload Content
          </Button>
        )}
      </div>

      {/* Subsection filter pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-compact-pill
          data-active={filter === 'all' ? 'true' : undefined}
          onClick={() => setFilter('all')}
          className={`px-3 py-1 rounded-full text-xs border transition-colors ${
            filter === 'all'
              ? '!bg-white !text-black border-white font-semibold shadow-sm'
              : 'bg-secondary/40 text-muted-foreground border-border/60 hover:text-foreground'
          }`}
        >
          All ({counts.all})
        </button>
        {SUBSECTIONS.map((sub) => {
          const Icon = sub.icon;
          const active = filter === sub.id;
          return (
            <button
              key={sub.id}
              type="button"
              data-compact-pill
              data-active={active ? 'true' : undefined}
              onClick={() => setFilter(sub.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs border transition-colors ${
                active
                  ? '!bg-white !text-black border-white font-semibold shadow-sm'
                  : 'bg-secondary/40 text-muted-foreground border-border/60 hover:text-foreground'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {sub.label} ({counts[sub.id]})
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading uploaded content...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border/60 bg-secondary/20 py-10 px-4 text-center">
          <Upload className="h-9 w-9 text-muted-foreground/50 mx-auto mb-3" />
          <p className="font-medium text-sm text-foreground">No uploaded content yet</p>
          <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
            Upload a Long Video, Reel, Image, or Text story through Averia&apos;s 10-rule verification pipeline to publish it to the feed and manage it here.
          </p>
          {!readOnly && (
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
              className="mt-4 gap-1.5 rounded-full !bg-white !text-black hover:!bg-white/90 font-semibold"
            >
              <Plus className="h-4 w-4" />
              Upload First Content
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {groupedSections.map((sec) => {
            const Icon = sec.icon;
            return (
              <div key={sec.id} className="space-y-2.5">
                <div className="flex items-center justify-between border-b border-border/40 pb-1.5">
                  <div className="flex items-center gap-2">
                    <Icon className="h-4 w-4 text-primary" />
                    <h3 className="font-heading text-sm font-semibold tracking-tight">{sec.label}</h3>
                    <span className="text-xs text-muted-foreground">({sec.rows.length})</span>
                  </div>
                </div>

                {sec.rows.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-3">No items in {sec.label}.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {sec.rows.map((item) => {
                      const isAi = item.newsCategory === 'ai';
                      const thumb = item.thumbnail || item.imageUrl;
                      return (
                        <div
                          key={item.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => navigate('/news', { state: { openArticle: item } })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              navigate('/news', { state: { openArticle: item } });
                            }
                          }}
                          className="group relative rounded-xl border border-border/60 bg-secondary/25 hover:bg-secondary/45 hover:border-border transition-all overflow-hidden cursor-pointer flex flex-col"
                        >
                          {/* Media preview */}
                          {sec.id !== 'text' && (
                            <div className={`relative w-full bg-black/50 overflow-hidden ${sec.id === 'short_video' ? 'aspect-[9/12] max-h-52' : 'aspect-video'}`}>
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={item.title}
                                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                                  loading="lazy"
                                />
                              ) : item.videoUrl ? (
                                <video
                                  src={item.videoUrl}
                                  muted
                                  playsInline
                                  preload="metadata"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-muted-foreground/50">
                                  <Icon className="h-8 w-8" />
                                </div>
                              )}
                              <span
                                className={`absolute top-2 left-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold backdrop-blur-md ${
                                  isAi
                                    ? 'bg-violet-600/85 text-white'
                                    : 'bg-emerald-600/85 text-white'
                                }`}
                              >
                                {isAi ? <Cpu className="h-2.5 w-2.5" /> : <ShieldCheck className="h-2.5 w-2.5" />}
                                {isAi ? 'AI Assist' : 'Trusted'}
                              </span>
                            </div>
                          )}

                          <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                            <div>
                              {sec.id === 'text' && (
                                <div className="mb-1.5 flex items-center gap-1.5">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      isAi
                                        ? 'bg-violet-500/20 text-violet-300'
                                        : 'bg-emerald-500/20 text-emerald-300'
                                    }`}
                                  >
                                    {isAi ? <Cpu className="h-2.5 w-2.5" /> : <ShieldCheck className="h-2.5 w-2.5" />}
                                    {isAi ? 'AI Assist' : 'Trusted'}
                                  </span>
                                  <span className="text-[11px] text-muted-foreground">{item.trustScore}%</span>
                                </div>
                              )}
                              <h4 className="text-sm font-medium line-clamp-2 text-foreground group-hover:text-primary transition-colors">
                                {item.title}
                              </h4>
                              {item.description && (
                                <p className="mt-1 text-xs text-muted-foreground line-clamp-2">
                                  {item.description}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground">
                              <span className="truncate">
                                {formatNewsDate(item.publishedAt)}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="inline-flex items-center gap-1 text-primary opacity-80 group-hover:opacity-100">
                                  Open <ExternalLink className="h-3 w-3" />
                                </span>
                                {!readOnly && (
                                  <button
                                    type="button"
                                    onClick={(e) => handleDelete(e, item)}
                                    disabled={deletingId === item.id}
                                    aria-label="Delete uploaded content"
                                    className="p-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                                  >
                                    {deletingId === item.id ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Trash2 className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!readOnly && (
        <CreateNewsModal
          open={createOpen}
          onOpenChange={setCreateOpen}
          onCreated={(created) => {
            setItems((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
          }}
        />
      )}
    </div>
  );
}

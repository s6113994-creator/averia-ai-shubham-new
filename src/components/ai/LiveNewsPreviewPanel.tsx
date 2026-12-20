import React, { useMemo, useState } from 'react';
import { ExternalLink, FileText, Film, Image as ImageIcon, Play, Search, ShieldCheck, Video, X } from 'lucide-react';
import type { LiveNewsRagItem, NewsCardMediaFilter } from '@/lib/aegisDataFactory';

interface LiveNewsPreviewPanelProps {
  items: LiveNewsRagItem[];
  initialFilter?: NewsCardMediaFilter;
  onClose?: () => void;
}

const FILTER_TABS: Array<{ id: NewsCardMediaFilter; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'all', label: 'All', icon: ShieldCheck },
  { id: 'video', label: 'Video', icon: Video },
  { id: 'reel', label: 'Reels', icon: Film },
  { id: 'image', label: 'Image', icon: ImageIcon },
  { id: 'text', label: 'Text', icon: FileText },
];

function getYouTubeId(url?: string): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/i);
  return m?.[1] || null;
}

function formatDate(raw?: string): string {
  if (!raw) return 'Live';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return 'Live';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export const LiveNewsPreviewPanel: React.FC<LiveNewsPreviewPanelProps> = ({
  items,
  initialFilter = 'all',
  onClose,
}) => {
  const [filter, setFilter] = useState<NewsCardMediaFilter>(initialFilter);
  const [search, setSearch] = useState('');
  const [playingId, setPlayingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(item => {
      const matchTab = filter === 'all' || item.mediaType === filter;
      const matchSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q);
      return matchTab && matchSearch;
    });
  }, [items, filter, search]);

  return (
    <div className="w-full h-full overflow-y-auto bg-[#090a0d] text-zinc-100 p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <header className="flex flex-col gap-3 border-b border-white/10 pb-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                Live Verified News
              </h2>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Read-only Supabase <code className="text-emerald-300">news_items</code> • {items.length} real records
              </p>
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="h-7 w-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-300 transition-colors"
                aria-label="Close news preview"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {FILTER_TABS.map(tab => {
                const Icon = tab.icon;
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-compact-pill
                    onClick={() => setFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                      active
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                        : 'bg-white/[0.04] text-zinc-400 border-white/10 hover:text-white hover:bg-white/[0.08]'
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <div className="relative w-full sm:w-56">
              <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search headlines..."
                className="w-full rounded-xl bg-zinc-900 border border-white/15 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-400/60"
              />
            </div>
          </div>
        </header>

        {filtered.length === 0 ? (
          <div className="text-center py-12 text-xs text-zinc-500 border border-dashed border-white/10 rounded-2xl">
            No {filter === 'all' ? '' : `${filter} `}news items match your search.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map((item, idx) => {
              const key = `${item.url || item.title}_${idx}`;
              const ytId = getYouTubeId(item.videoUrl || item.url);
              const thumb = item.imageUrl || (ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : undefined);
              const isPlaying = playingId === key;
              const isDirectVideo = Boolean(item.videoUrl && /\.(mp4|webm|ogg)(\?|$)/i.test(item.videoUrl));
              const isPlayable = item.mediaType === 'video' || item.mediaType === 'reel';

              return (
                <article
                  key={key}
                  className="group rounded-2xl border border-white/10 bg-[#121316] p-3.5 hover:border-emerald-400/40 hover:bg-[#17191e] transition-all flex flex-col gap-2.5 shadow-lg"
                >
                  {(thumb || (isPlayable && ytId) || isDirectVideo) && (
                    <div
                      className={`relative overflow-hidden rounded-xl bg-black border border-white/10 ${
                        item.mediaType === 'reel' ? 'aspect-[9/12] max-h-60 w-full mx-auto' : 'aspect-video'
                      }`}
                    >
                      {isPlaying && ytId ? (
                        <iframe
                          src={`https://www.youtube.com/embed/${ytId}?autoplay=1`}
                          className="w-full h-full"
                          allow="autoplay; encrypted-media; picture-in-picture"
                          allowFullScreen
                          title={item.title}
                        />
                      ) : isPlaying && isDirectVideo && item.videoUrl ? (
                        <video src={item.videoUrl} controls autoPlay poster={thumb} className="w-full h-full object-cover" />
                      ) : (
                        <>
                          {thumb ? (
                            <img src={thumb} alt={item.title} className="w-full h-full object-cover" loading="lazy" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-zinc-900 text-zinc-500">
                              <Video className="h-6 w-6" />
                            </div>
                          )}
                          {isPlayable && (ytId || isDirectVideo) && (
                            <button
                              type="button"
                              onClick={() => setPlayingId(key)}
                              className="absolute inset-0 flex items-center justify-center bg-black/35 hover:bg-black/20 transition-colors"
                              aria-label={`Play ${item.title}`}
                            >
                              <span className="h-10 w-10 rounded-full bg-emerald-500/90 text-black flex items-center justify-center shadow-lg">
                                <Play className="h-4 w-4 ml-0.5 fill-current" />
                              </span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 font-medium capitalize">
                      {item.mediaType === 'video' ? 'Video' : item.mediaType === 'reel' ? 'Reel' : item.mediaType}
                    </span>
                    <span className="text-zinc-400 truncate">
                      {item.source} • {formatDate(item.publishedAt)}
                    </span>
                  </div>

                  <h3 className="text-xs sm:text-sm font-semibold text-white leading-snug line-clamp-2 group-hover:text-emerald-200 transition-colors">
                    {item.title}
                  </h3>
                  <p className="text-[11.5px] text-zinc-400 leading-relaxed line-clamp-2 flex-1">
                    {item.summary}
                  </p>

                  <div className="flex items-center justify-between pt-2 border-t border-white/[0.06] text-[10.5px]">
                    <span className="inline-flex items-center gap-1 text-emerald-300/90 font-medium">
                      <ShieldCheck className="h-3 w-3" />
                      {typeof item.trustScore === 'number' ? `${item.trustScore}% Trust` : 'Verified'}
                    </span>
                    {(item.url || item.videoUrl) && (
                      <a
                        href={item.url || item.videoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200 font-medium"
                      >
                        Open
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

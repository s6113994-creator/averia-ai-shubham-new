import { supabase } from '@/integrations/supabase/client';

export type AegisSourceSection = 'studio' | 'news' | 'trade' | 'user_chat';

export interface VerifiedExampleInput {
  sourceSection: AegisSourceSection;
  prompt: string;
  response: string;
  language?: string;
  passedVerification?: boolean;
  metadata?: Record<string, unknown>;
}

export interface VerifiedExampleRecord extends VerifiedExampleInput {
  id: string;
  hash: string;
  language: string;
  passedVerification: boolean;
  createdAt: string;
}

export interface TrustedNewsContextItem {
  title: string;
  summary: string;
  evidence?: string;
  url?: string;
  source?: string;
  storedAt: string;
}

export const AEGIS_DATASET_KEY = 'aegis_verified_dataset';
export const AEGIS_NEWS_RAG_KEY = 'aegis_news_rag_context';
const MAX_LOCAL_EXAMPLES = 500;
const MAX_NEWS_RAG_ITEMS = 40;

function simpleHash(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) | 0;
  }
  return `aegis_${(hash >>> 0).toString(16)}`;
}

function safeReadStorage<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteStorage(key: string, value: unknown): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Gracefully ignore storage quota / private-mode errors
  }
}

export function getVerifiedDataset(): VerifiedExampleRecord[] {
  const data = safeReadStorage<VerifiedExampleRecord[]>(AEGIS_DATASET_KEY, []);
  return Array.isArray(data) ? data : [];
}

/**
 * Dual-Factory autonomous data recorder:
 * 1. Deduplicates and persists locally in `localStorage["aegis_verified_dataset"]`.
 * 2. Performs a safe, non-blocking insert into Supabase table `aegis_training_factory`
 *    (silently skipping if the table/env/auth is unavailable so UI never crashes).
 */
export function recordVerifiedExample(input: VerifiedExampleInput): VerifiedExampleRecord | null {
  const prompt = (input.prompt || '').trim();
  const response = (input.response || '').trim();
  if (!prompt || !response) return null;

  const hash = simpleHash(`${input.sourceSection}::${prompt}::${response}`);
  const existing = getVerifiedDataset();
  const existingRecord = existing.find(item => item.hash === hash);
  if (existingRecord) {
    return existingRecord;
  }

  const record: VerifiedExampleRecord = {
    id: `${hash}_${Date.now().toString(36)}`,
    hash,
    sourceSection: input.sourceSection,
    prompt,
    response,
    language: input.language || 'en',
    passedVerification: Boolean(input.passedVerification),
    metadata: input.metadata || {},
    createdAt: new Date().toISOString(),
  };

  const next = [record, ...existing].slice(0, MAX_LOCAL_EXAMPLES);
  safeWriteStorage(AEGIS_DATASET_KEY, next);

  // Non-blocking best-effort cloud sync into Supabase `aegis_training_factory`
  void (async () => {
    try {
      const { error } = await (supabase as any).from('aegis_training_factory').insert({
        source_section: record.sourceSection,
        prompt: record.prompt,
        response: record.response,
        language: record.language,
        passed_verification: record.passedVerification,
        metadata: {
          ...(record.metadata || {}),
          dedup_hash: record.hash,
          client_created_at: record.createdAt,
        },
      });
      if (error) {
        // Table may not exist yet or RLS may reject; keep local dataset intact
        return;
      }
    } catch {
      // Never crash UI on missing table/env/network errors
    }
  })();

  return record;
}

/**
 * Serializes `aegis_verified_dataset` into LoRA/Colab-ready JSONL lines.
 */
export function buildTrainingJsonl(records: VerifiedExampleRecord[] = getVerifiedDataset()): string {
  return records
    .map(r =>
      JSON.stringify({
        messages: [
          { role: 'user', content: r.prompt },
          { role: 'assistant', content: r.response },
        ],
        source_section: r.sourceSection,
        language: r.language,
        passed_verification: r.passedVerification,
        metadata: r.metadata || {},
        created_at: r.createdAt,
      })
    )
    .join('\n');
}

/**
 * Triggers a browser download of `aegis_verified_dataset` as `.jsonl`.
 */
export function exportVerifiedDatasetJsonl(filename = 'aegis_verified_dataset.jsonl'): number {
  const records = getVerifiedDataset();
  const jsonl = buildTrainingJsonl(records);
  if (typeof document === 'undefined' || typeof Blob === 'undefined') {
    return records.length;
  }

  const blob = new Blob([jsonl], { type: 'application/jsonl;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return records.length;
}

/**
 * Stores summarized trusted news context (`title`, `summary`, `evidence`) into local RAG memory
 * so Aegis can reference fresh news context in Chat Mode.
 */
export function storeTrustedNewsContext(
  items: Array<{ title: string; summary: string; evidence?: string; url?: string; source?: string }>
): number {
  if (!Array.isArray(items) || items.length === 0) return 0;

  const existing = safeReadStorage<TrustedNewsContextItem[]>(AEGIS_NEWS_RAG_KEY, []);
  const byTitle = new Map<string, TrustedNewsContextItem>();
  for (const item of Array.isArray(existing) ? existing : []) {
    if (item?.title) byTitle.set(item.title.toLowerCase().trim(), item);
  }

  const now = new Date().toISOString();
  let added = 0;
  for (const item of items) {
    const title = (item.title || '').trim();
    const summary = (item.summary || '').trim();
    if (!title || !summary) continue;
    const key = title.toLowerCase();
    if (!byTitle.has(key)) added++;
    byTitle.set(key, {
      title: title.slice(0, 180),
      summary: summary.slice(0, 400),
      evidence: item.evidence?.slice(0, 240),
      url: item.url,
      source: item.source,
      storedAt: now,
    });
  }

  const merged = Array.from(byTitle.values())
    .sort((a, b) => (b.storedAt > a.storedAt ? 1 : -1))
    .slice(0, MAX_NEWS_RAG_ITEMS);

  safeWriteStorage(AEGIS_NEWS_RAG_KEY, merged);
  return added;
}

/**
 * Returns compact trusted-news RAG context when the user asks a fresh-news question.
 */
export function getTrustedNewsRagPrompt(query: string, maxItems = 4): string | null {
  const isNewsQuery = /\b(news|latest|today|breaking|headline|headlines|update|updates|khabar|taaza|recent|verify|fact|current|event|events|trade|market|markets|stock|stocks|nifty|sensex|crypto|economy)\b/i.test(
    query || ''
  );
  if (!isNewsQuery) return null;

  const items = safeReadStorage<TrustedNewsContextItem[]>(AEGIS_NEWS_RAG_KEY, []);
  if (!Array.isArray(items) || items.length === 0) return null;

  const terms = (query || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(t => t.length >= 3);

  const scored = items
    .map(item => {
      const hay = `${item.title} ${item.summary} ${item.evidence || ''}`.toLowerCase();
      const score = terms.reduce((acc, term) => acc + (hay.includes(term) ? 1 : 0), 0);
      return { item, score };
    })
    .sort((a, b) => b.score - a.score || (b.item.storedAt > a.item.storedAt ? 1 : -1))
    .slice(0, maxItems)
    .map(entry => entry.item);

  if (scored.length === 0) return null;

  const lines = scored.map(
    (n, idx) =>
      `${idx + 1}. ${n.title} — ${n.summary}${n.evidence ? ` [Evidence: ${n.evidence}]` : ''}${n.source ? ` (${n.source})` : ''}`
  );

  return `[Verified News Memory Context]\n${lines.join('\n')}`;
}

export type NewsCardMediaFilter = 'all' | 'video' | 'reel' | 'image' | 'text';

export interface LiveNewsRagItem {
  title: string;
  summary: string;
  source: string;
  url?: string;
  category?: string;
  publishedAt?: string;
  imageUrl?: string;
  videoUrl?: string;
  trustScore?: number;
  mediaType: Exclude<NewsCardMediaFilter, 'all'>;
}

const LIVE_NEWS_QUERY_REGEX =
  /\b(news|latest|today|breaking|headline|headlines|update|updates|khabar|taaza|samachar|recent|verify|fact|current|event|events|trade|market|markets|stock|stocks|nifty|sensex|crypto|economy|reel|video)\b/i;

function extractYouTubeVideoId(url?: string): string | null {
  if (!url) return null;
  const match = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/i);
  return match?.[1] || null;
}

function inferMediaType(row: any): Exclude<NewsCardMediaFilter, 'all'> {
  const combinedUrl = `${row?.video_url || ''} ${row?.url || ''}`;
  if (/youtube\.com\/shorts\//i.test(combinedUrl)) return 'reel';
  if (/youtube\.com\/watch|youtu\.be\/|\.(mp4|webm|ogg)(\?|$)/i.test(combinedUrl)) return 'video';

  const rawType = String(row?.media_type || row?.type || '').toLowerCase();
  if (rawType === 'reel' || rawType === 'short' || rawType === 'shorts') return 'reel';
  if (rawType === 'video' || rawType === 'long' || rawType === 'long_video') return 'video';
  if (rawType === 'image' || rawType === 'photo') return 'image';
  if (rawType === 'text' || rawType === 'article') return 'text';
  if (row?.video_url) return 'video';
  if (row?.image_url) return 'image';
  return 'text';
}

/**
 * Read-only query for the latest rows from permanent Supabase `news_items`,
 * including `title`, `summary`, `source`, `published_at`, `image_url`, `video_url`, `media_type`, `trust_score`, and `url`.
 * Auto-derives YouTube thumbnails (`https://img.youtube.com/vi/<ID>/hqdefault.jpg`) when missing.
 * Falls back cleanly to cached `localStorage` news if unavailable.
 */
export async function fetchLiveNewsItems(
  limit = 12,
  mediaFilter: NewsCardMediaFilter = 'all'
): Promise<LiveNewsRagItem[]> {
  try {
    const { data, error } = await (supabase as any)
      .from('news_items')
      .select('title, summary, description, content, source, source_name, published_at, created_at, image_url, video_url, media_type, category, trust_score, url')
      .order('published_at', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(Math.max(limit * 2, 24));

    if (!error && Array.isArray(data) && data.length > 0) {
      const mapped: LiveNewsRagItem[] = data
        .map((row: any): LiveNewsRagItem => {
          const videoUrl = row?.video_url ? String(row.video_url) : undefined;
          const url = row?.url ? String(row.url) : undefined;
          const ytId = extractYouTubeVideoId(videoUrl || url);
          const rawImage = row?.image_url ? String(row.image_url) : undefined;
          const imageUrl = rawImage || (ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : undefined);
          const rawTrust = Number(row?.trust_score);

          return {
            title: String(row?.title || '').trim(),
            summary: String(row?.summary || row?.description || row?.content || row?.title || '')
              .replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 260),
            source: String(row?.source || row?.source_name || 'Averia News').trim(),
            url,
            category: row?.category ? String(row.category) : undefined,
            publishedAt: row?.published_at || row?.created_at || undefined,
            imageUrl,
            videoUrl,
            trustScore: Number.isFinite(rawTrust) && rawTrust > 0 ? Math.round(rawTrust) : undefined,
            mediaType: inferMediaType(row),
          };
        })
        .filter((n: LiveNewsRagItem) => n.title.length > 0);

      if (mapped.length > 0) {
        // Refresh local cache silently for offline/fallback continuity
        storeTrustedNewsContext(
          mapped.map(n => ({
            title: n.title,
            summary: n.summary,
            evidence: `Live Supabase news_items: ${n.source}`,
            url: n.url,
            source: n.source,
          }))
        );
        const filtered =
          mediaFilter === 'all' ? mapped : mapped.filter(item => item.mediaType === mediaFilter);
        return (filtered.length > 0 ? filtered : mapped).slice(0, limit);
      }
    }
  } catch {
    // Gracefully fall back to cached localStorage news
  }

  const cached = safeReadStorage<TrustedNewsContextItem[]>(AEGIS_NEWS_RAG_KEY, []);
  if (Array.isArray(cached) && cached.length > 0) {
    return cached.slice(0, limit).map(item => ({
      title: item.title,
      summary: item.summary,
      source: item.source || 'Averia News Cache',
      url: item.url,
      publishedAt: item.storedAt,
      mediaType: 'text',
    }));
  }

  return [];
}

/**
 * Fetches live read-only news context from Supabase `news_items` (latest 8 rows,
 * falling back to cached localStorage news) whenever the user asks about fresh news,
 * current events, market, or trade updates.
 */
export async function fetchLiveNewsRagPrompt(
  query: string,
  limit = 8
): Promise<string | null> {
  if (!LIVE_NEWS_QUERY_REGEX.test(query || '')) return null;
  const items = await fetchLiveNewsItems(limit);
  if (items.length === 0) {
    return getTrustedNewsRagPrompt(query, limit);
  }
  const lines = items.map(
    (n, idx) =>
      `${idx + 1}. ${n.title} — ${n.summary} [Source: ${n.source}${n.category ? ` • ${n.category}` : ''}]`
  );
  return `[Live Verified News Context (Read-Only from Supabase news_items)]\nUse these real, current headlines directly when answering. NEVER say you cannot fetch real-time data.\n${lines.join('\n')}`;
}

/**
 * Builds a dark News-page-style interactive HTML cards view populated with real
 * Supabase `news_items` rows, including filter tabs (`All | Long Video | Reels | Images | Text`),
 * embedded video/reel/image previews, source + date badges, 2-line summaries, and clickable links.
 */
export function buildInteractiveNewsCardsHtml(
  items: LiveNewsRagItem[],
  initialFilter: NewsCardMediaFilter = 'all'
): string {
  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const getMediaBadge = (t: LiveNewsRagItem['mediaType']) =>
    t === 'video' ? 'Long Video' : t === 'reel' ? 'Reel' : t === 'image' ? 'Image' : 'Text';

  const getEmbedSrc = (videoUrl?: string): string | null => {
    if (!videoUrl) return null;
    const ytMatch = videoUrl.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    if (ytMatch?.[1]) return `https://www.youtube.com/embed/${ytMatch[1]}`;
    return null;
  };

  const cards = items
    .map((n, idx) => {
      const embedSrc = getEmbedSrc(n.videoUrl);
      const isDirectVideo = Boolean(n.videoUrl && /\.(mp4|webm|ogg)(\?|$)/i.test(n.videoUrl));
      const mediaBlock =
        n.mediaType === 'video' || n.mediaType === 'reel'
          ? embedSrc
            ? `<div class="relative ${n.mediaType === 'reel' ? 'aspect-[9/12] max-h-64 mx-auto w-full' : 'aspect-video'} overflow-hidden rounded-xl bg-black border border-white/10">
                 <iframe src="${esc(embedSrc)}" class="w-full h-full" allowfullscreen loading="lazy" title="${esc(n.title)}"></iframe>
               </div>`
            : isDirectVideo
              ? `<div class="relative ${n.mediaType === 'reel' ? 'aspect-[9/12] max-h-64 mx-auto w-full' : 'aspect-video'} overflow-hidden rounded-xl bg-black border border-white/10">
                   <video src="${esc(n.videoUrl!)}" controls preload="metadata" poster="${esc(n.imageUrl || '')}" class="w-full h-full object-cover"></video>
                 </div>`
              : n.imageUrl
                ? `<div class="relative aspect-video overflow-hidden rounded-xl bg-zinc-800 border border-white/10">
                     <img src="${esc(n.imageUrl)}" alt="${esc(n.title)}" class="w-full h-full object-cover" loading="lazy" />
                     <span class="absolute inset-0 flex items-center justify-center bg-black/35 text-white text-xs font-semibold">▶ ${getMediaBadge(n.mediaType)}</span>
                   </div>`
                : ''
          : n.imageUrl
            ? `<div class="relative aspect-video overflow-hidden rounded-xl bg-zinc-800 border border-white/10">
                 <img src="${esc(n.imageUrl)}" alt="${esc(n.title)}" class="w-full h-full object-cover" loading="lazy" />
               </div>`
            : '';

      const dateLabel = n.publishedAt
        ? esc(new Date(n.publishedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }))
        : 'Live';

      return `
      <article data-media="${esc(n.mediaType)}" class="news-card group rounded-2xl border border-white/10 bg-[#121316] p-4 hover:border-emerald-400/40 hover:bg-[#17191e] transition-all flex flex-col gap-3 shadow-lg">
        ${mediaBlock}
        <div class="flex items-center justify-between gap-2 text-[11px]">
          <span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 font-medium">${getMediaBadge(n.mediaType)}</span>
          <span class="text-zinc-400 truncate">${esc(n.source)} • ${dateLabel}</span>
        </div>
        <h2 class="text-sm font-semibold text-white leading-snug group-hover:text-emerald-200 transition-colors">${idx + 1}. ${esc(n.title)}</h2>
        <p class="text-xs text-zinc-400 leading-relaxed flex-1" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${esc(n.summary)}</p>
        <div class="flex items-center justify-between pt-2 border-t border-white/[0.06]">
          <span class="text-[10px] uppercase tracking-wider text-zinc-500">${esc(n.category || 'general')}</span>
          ${n.url || n.videoUrl ? `<a href="${esc(n.url || n.videoUrl || '#')}" target="_blank" rel="noopener noreferrer" class="text-xs font-medium text-emerald-300 hover:text-emerald-200">Open Source →</a>` : ''}
        </div>
      </article>`;
    })
    .join('\n');

  const tabs: Array<{ id: NewsCardMediaFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'video', label: 'Long Video' },
    { id: 'reel', label: 'Reels' },
    { id: 'image', label: 'Images' },
    { id: 'text', label: 'Text' },
  ];

  const tabsHtml = tabs
    .map(
      t => `<button type="button" data-filter="${t.id}" class="filter-tab px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
        t.id === initialFilter
          ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
          : 'bg-white/[0.04] text-zinc-400 border-white/10 hover:text-white hover:bg-white/[0.08]'
      }">${t.label}</button>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Live Verified News Feed</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-[#090a0d] text-zinc-100 min-h-screen p-4 sm:p-7 font-sans">
  <div class="max-w-6xl mx-auto space-y-5">
    <header class="flex flex-col gap-4 border-b border-white/10 pb-4">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 class="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <span class="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            Live Verified News Cards
          </h1>
          <p class="text-xs text-zinc-400 mt-0.5">Read-only from Supabase <code>news_items</code> (${items.length} real records)</p>
        </div>
        <input id="newsSearch" type="search" placeholder="Search headlines..." class="w-full sm:w-64 rounded-xl bg-zinc-900 border border-white/15 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-400/60" />
      </div>
      <div class="flex flex-wrap items-center gap-2" id="filterTabs">
        ${tabsHtml}
      </div>
    </header>
    <main id="newsGrid" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      ${cards || '<p class="text-sm text-zinc-400">No live news items available right now.</p>'}
    </main>
    <p id="emptyFilter" class="hidden text-center text-xs text-zinc-500 py-8">No items match this filter.</p>
  </div>
  <script>
    (function () {
      var activeFilter = ${JSON.stringify(initialFilter)};
      var input = document.getElementById('newsSearch');
      var cards = Array.from(document.querySelectorAll('.news-card'));
      var tabs = Array.from(document.querySelectorAll('.filter-tab'));
      var empty = document.getElementById('emptyFilter');

      function applyFilters() {
        var q = input ? input.value.toLowerCase().trim() : '';
        var visible = 0;
        cards.forEach(function (card) {
          var media = card.getAttribute('data-media') || 'text';
          var matchTab = activeFilter === 'all' || media === activeFilter;
          var matchSearch = !q || card.textContent.toLowerCase().indexOf(q) !== -1;
          var show = matchTab && matchSearch;
          card.style.display = show ? '' : 'none';
          if (show) visible++;
        });
        if (empty) empty.classList.toggle('hidden', visible > 0);
      }

      tabs.forEach(function (btn) {
        btn.addEventListener('click', function () {
          activeFilter = btn.getAttribute('data-filter') || 'all';
          tabs.forEach(function (t) {
            var isAct = t === btn;
            t.className = 'filter-tab px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ' + (
              isAct
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                : 'bg-white/[0.04] text-zinc-400 border-white/10 hover:text-white hover:bg-white/[0.08]'
            );
          });
          applyFilters();
        });
      });

      if (input) input.addEventListener('input', applyFilters);
      applyFilters();
    })();
  </script>
</body>
</html>`;
}

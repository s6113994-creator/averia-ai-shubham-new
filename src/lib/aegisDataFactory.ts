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

export interface LiveNewsRagItem {
  title: string;
  summary: string;
  source: string;
  url?: string;
  category?: string;
  publishedAt?: string;
}

const LIVE_NEWS_QUERY_REGEX =
  /\b(news|latest|today|breaking|headline|headlines|update|updates|khabar|taaza|recent|verify|fact|current|event|events|trade|market|markets|stock|stocks|nifty|sensex|crypto|economy)\b/i;

/**
 * Read-only query for the latest rows from Supabase `news_items`,
 * falling back cleanly to cached `localStorage` news if unavailable.
 */
export async function fetchLiveNewsItems(limit = 8): Promise<LiveNewsRagItem[]> {
  try {
    const { data, error } = await (supabase as any)
      .from('news_items')
      .select('*')
      .order('published_at', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(limit);

    if (!error && Array.isArray(data) && data.length > 0) {
      const mapped: LiveNewsRagItem[] = data
        .map((row: any) => ({
          title: String(row?.title || '').trim(),
          summary: String(row?.description || row?.summary || row?.content || row?.title || '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 260),
          source: String(row?.source_name || row?.source || 'Averia News').trim(),
          url: row?.url ? String(row.url) : undefined,
          category: row?.category ? String(row.category) : undefined,
          publishedAt: row?.published_at || row?.created_at || undefined,
        }))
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
        return mapped;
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
 * Builds a clean, interactive Tailwind HTML news-cards view populated with real
 * `news_items` rows for rendering directly inside Averia Studio Live Preview.
 */
export function buildInteractiveNewsCardsHtml(items: LiveNewsRagItem[]): string {
  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const cards = items
    .map(
      (n, idx) => `
      <article data-category="${esc((n.category || 'general').toLowerCase())}" class="news-card group rounded-2xl border border-white/10 bg-zinc-900/80 p-5 hover:border-emerald-400/40 hover:bg-zinc-900 transition-all flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2 text-[11px]">
          <span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 font-medium">${esc(n.category || 'News')}</span>
          <span class="text-zinc-400 truncate">${esc(n.source)}</span>
        </div>
        <h2 class="text-sm font-semibold text-white leading-snug group-hover:text-emerald-200 transition-colors">${idx + 1}. ${esc(n.title)}</h2>
        <p class="text-xs text-zinc-400 leading-relaxed flex-1">${esc(n.summary)}</p>
        <div class="flex items-center justify-between pt-2 border-t border-white/[0.06]">
          <span class="text-[10px] text-zinc-500">${n.publishedAt ? esc(new Date(n.publishedAt).toLocaleDateString()) : 'Live'}</span>
          ${n.url ? `<a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer" class="text-xs font-medium text-emerald-300 hover:text-emerald-200">Read Source →</a>` : ''}
        </div>
      </article>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Live Verified News Feed</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-zinc-950 text-zinc-100 min-h-screen p-5 sm:p-8 font-sans">
  <div class="max-w-5xl mx-auto space-y-6">
    <header class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
      <div>
        <h1 class="text-xl font-bold text-white flex items-center gap-2">
          <span class="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
          Live Verified News Cards
        </h1>
        <p class="text-xs text-zinc-400 mt-1">Populated read-only from Supabase <code>news_items</code> (${items.length} latest headlines)</p>
      </div>
      <input id="newsSearch" type="search" placeholder="Filter headlines..." class="w-full sm:w-64 rounded-xl bg-zinc-900 border border-white/15 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-400/60" />
    </header>
    <main id="newsGrid" class="grid grid-cols-1 md:grid-cols-2 gap-4">
      ${cards || '<p class="text-sm text-zinc-400">No live news items available right now.</p>'}
    </main>
  </div>
  <script>
    const input = document.getElementById('newsSearch');
    const cards = Array.from(document.querySelectorAll('.news-card'));
    if (input) {
      input.addEventListener('input', function () {
        const q = input.value.toLowerCase().trim();
        cards.forEach(function (card) {
          card.style.display = !q || card.textContent.toLowerCase().includes(q) ? '' : 'none';
        });
      });
    }
  </script>
</body>
</html>`;
}

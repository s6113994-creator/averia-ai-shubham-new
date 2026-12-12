import { supabase } from '@/integrations/supabase/client';
import { stripHtml } from '@/lib/text';
import type {
  MediaNewsArticle,
  MediaType,
  NewsFeedCategory,
  NewsVerificationMetadata,
} from '@/types/news-media';

export const FEED_PAGE_SIZE = 30;
export const SEARCH_BATCH_SIZE = 30;
export const SEARCH_FETCH_TARGET = 100;

const SEARCH_STOPWORDS = new Set([
  'the', 'a', 'an', 'in', 'on', 'at', 'of', 'for', 'to', 'by', 'with', 'and', 'or', 'is', 'are',
  'was', 'were', 'be', 'as', 'from', 'about', 'that', 'this', 'ji', 'news', 'latest', 'update',
  'updates', 'today', 'live', 'video', 'videos', 'reel', 'reels', 'short', 'shorts', 'ka', 'ki',
  'ke', 'ko', 'me', 'mein', 'se', 'par', 'aur', 'kya', 'hai', 'hain', 'ho', 'tha', 'thi', 'the',
  'part', 'episode', 'chapter', 'season', 'vol', 'volume',
]);

const GENERIC_COMMON_WORDS = new Set([
  'full', 'course', 'shot', 'one', 'two', 'three', 'watch', 'online', 'free', 'download', 'hd',
  'movie', 'film', 'song', 'video', 'class', 'tutorial', 'overview', 'summary', 'best', 'top',
  'new', 'part', 'episode', 'review',
]);

export function extractSearchTerms(query: string): { phrase: string; tokens: string[] } {
  const phrase = query.trim().toLowerCase().replace(/\s+/g, ' ');
  const rawTokens = phrase
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  const significant = rawTokens.filter((t) => !SEARCH_STOPWORDS.has(t));
  return {
    phrase,
    tokens: significant.length > 0 ? Array.from(new Set(significant)) : Array.from(new Set(rawTokens)),
  };
}

/**
 * Computes strict relevance score across title, description, tags/topic, and content.
 * Requires strong matching of meaningful query terms and phrases (supporting English, Hindi/Devanagari,
 * and transliterated queries).
 * Returns 0 when an item does not genuinely match the query so unrelated items (e.g. unrelated movies,
 * world history, or generic topics) are excluded.
 */
export function computeQueryRelevanceScore(
  item: {
    title?: string | null;
    description?: string | null;
    content?: string | null;
    topic?: string | null;
    category?: string | null;
    source?: { name?: string | null };
    source_name?: string | null;
  },
  query: string,
): number {
  const { phrase, tokens } = extractSearchTerms(query);
  if (!phrase || tokens.length === 0) return 0;

  const title = (item.title || '').toLowerCase();
  const desc = (item.description || '').toLowerCase();
  const content = (item.content || '').toLowerCase();
  const tags = `${item.topic || ''} ${item.category || ''} ${item.source?.name || item.source_name || ''}`.toLowerCase();

  let score = 0;
  let exactPhraseInTitle = false;
  let exactPhraseInBody = false;

  if (phrase.length >= 3) {
    if (title.includes(phrase)) {
      score += 250;
      exactPhraseInTitle = true;
    } else if (desc.includes(phrase) || tags.includes(phrase)) {
      score += 110;
      exactPhraseInBody = true;
    } else if (content.includes(phrase)) {
      score += 70;
      exactPhraseInBody = true;
    }
  }

  // Identify distinctive primary tokens (excluding common words like course, full, movie)
  const distinctiveTokens = tokens.filter((t) => !GENERIC_COMMON_WORDS.has(t));
  const primaryEntityToken = distinctiveTokens[0] || tokens[0];

  let titleTokenMatches = 0;
  let bodyTokenMatches = 0;
  let matchedTokenCount = 0;
  let primaryEntityMatched = false;

  for (const tok of tokens) {
    const isAscii = /^[a-z0-9]+$/i.test(tok);
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordRe = isAscii
      ? new RegExp(`\\b${escaped}\\b`, 'i')
      : new RegExp(`(?:^|[\\s,.;:!?()'"\\-])${escaped}(?:$|[\\s,.;:!?()'"\\-])`, 'i');

    let matchedThis = false;

    if (wordRe.test(title)) {
      score += 60;
      titleTokenMatches += 1;
      matchedThis = true;
      if (tok === primaryEntityToken) primaryEntityMatched = true;
    } else if (title.includes(tok)) {
      // Substring match in title
      score += 35;
      titleTokenMatches += 1;
      matchedThis = true;
      if (tok === primaryEntityToken) primaryEntityMatched = true;
    }

    if (wordRe.test(desc) || wordRe.test(tags)) {
      score += 20;
      bodyTokenMatches += 1;
      matchedThis = true;
      if (tok === primaryEntityToken) primaryEntityMatched = true;
    } else if (desc.includes(tok) || tags.includes(tok)) {
      score += 12;
      bodyTokenMatches += 1;
      matchedThis = true;
      if (tok === primaryEntityToken) primaryEntityMatched = true;
    } else if (wordRe.test(content) || content.includes(tok)) {
      score += 8;
      bodyTokenMatches += 1;
      matchedThis = true;
      if (tok === primaryEntityToken) primaryEntityMatched = true;
    }

    if (matchedThis) {
      matchedTokenCount += 1;
    }
  }

  // If no tokens matched at all, exclude immediately
  if (matchedTokenCount === 0 && !exactPhraseInTitle && !exactPhraseInBody) {
    return 0;
  }

  // Require the primary distinctive entity token to match when distinct tokens exist
  if (distinctiveTokens.length > 0 && !primaryEntityMatched && !exactPhraseInTitle && !exactPhraseInBody) {
    return 0;
  }

  // Token coverage ratio
  const coverageRatio = matchedTokenCount / tokens.length;

  // Single-word query requirements
  if (tokens.length === 1) {
    const single = tokens[0];
    const isAscii = /^[a-z0-9]+$/i.test(single);
    const escaped = single.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordRe = isAscii
      ? new RegExp(`\\b${escaped}\\b`, 'i')
      : new RegExp(`(?:^|[\\s,.;:!?()'"\\-])${escaped}(?:$|[\\s,.;:!?()'"\\-])`, 'i');

    // Must match whole word in title or description, or be a clear substring in title
    if (!wordRe.test(title) && !wordRe.test(desc) && !title.includes(single)) {
      return 0;
    }
    return score;
  }

  // Multi-word query requirements:
  // Must match exact phrase OR satisfy strict token overlap
  if (exactPhraseInTitle) {
    return score + Math.round(coverageRatio * 50);
  }

  if (exactPhraseInBody) {
    // If exact phrase is in body, require at least 1 token also in title or high coverage
    if (titleTokenMatches > 0 || coverageRatio >= 0.5) {
      return score + Math.round(coverageRatio * 30);
    }
    return 0;
  }

  // When exact phrase is not found:
  // For queries with 2 tokens: both tokens must match somewhere, or at least 1 must match in title
  if (tokens.length === 2) {
    if (titleTokenMatches >= 1 && matchedTokenCount >= 1) {
      return score;
    }
    if (matchedTokenCount === 2) {
      return score;
    }
    return 0;
  }

  // For queries with 3 tokens: require at least 2 tokens matched and at least 1 token in title
  if (tokens.length === 3) {
    if (matchedTokenCount >= 2 && titleTokenMatches >= 1) {
      return score;
    }
    return 0;
  }

  // For queries with 4+ tokens: require >= 50% coverage and at least 1 key token in title
  if (tokens.length >= 4) {
    if (coverageRatio >= 0.5 && (titleTokenMatches >= 1 || coverageRatio >= 0.75)) {
      return score;
    }
    return 0;
  }

  return 0;
}

const AI_GENERATION_REGEX =
  /\b(AI[- ]generated|AI[- ]created|AI[- ]made|made with AI|generated by AI|AI[- ]synthesized|AI[- ]voice(?:d|over)?|AI[- ]avatar|virtual anchor|AI[- ]anchor|AI[- ]short film|AI[- ]animation|generative AI|text[- ]to[- ]video|text[- ]to[- ]image|image[- ]to[- ]video|deepfake|Sora|Veo\s?[23]?|Runway Gen[- ]?[234]?|Kling AI|Midjourney|Stable Diffusion|Flux\.?1|DALL[- ]?E|Suno|Udio|ElevenLabs|HeyGen|Synthesia)\b/i;

const AI_CORE_REGEX =
  /\b(artificial intelligence|machine learning|deep learning|neural network(?:s)?|large language model(?:s)?|LLM(?:s)?|OpenAI|ChatGPT|GPT[- ]?[45o]|Anthropic|Claude\s?(?:3|4|sonnet|opus|haiku)?|Google DeepMind|DeepMind|Gemini\s?(?:1\.5|2\.0|2\.5|3|AI|pro|flash|ultra)?|Grok|Llama\s?[234]|Mistral|DeepSeek|Qwen|Perplexity|agentic AI|AI agent(?:s)?|AI model(?:s)?|AI chip(?:s)?|Nvidia AI|Hugging\s?Face|foundation model|AI research|AI startup|AI breakthrough|AI safety|AGI)\b/i;

const NON_AI_GENERAL_NOISE_REGEX =
  /\b(cricket|ipl|football|soccer|olympics|election(?:s)?|parliament|weather forecast|earthquake|flood(?:s|ing)?|stock market|sensex|nifty|box office|celebrity)\b/i;

const HYGIENE_BLOCK_REGEX =
  /\b(porn|xxx|onlyfans|nsfw|nude|nudity|erotic|sex tape|escort|camgirl|casino|betting|gambling|teen sex|adult video|doctors hate|one weird trick|you won'?t believe what happened|miracle pill|free crypto giveaway|whatsapp leak)\b/i;

export function isCleanHighSignalArticle(
  article: Pick<MediaNewsArticle, 'title' | 'description' | 'url' | 'source'>,
): boolean {
  const title = (article.title || '').trim();
  if (!title || title.length < 4 || title === '[Removed]') return false;
  if (/^https?:\/\/?$/i.test(title)) return false;
  const combined = `${title} ${article.description || ''} ${article.source?.name || ''}`;
  if (HYGIENE_BLOCK_REGEX.test(combined)) return false;
  return true;
}

export function isStrictAiArticle(
  article: Pick<MediaNewsArticle, 'title' | 'description' | 'source' | 'newsCategory' | 'verificationMetadata'>,
): boolean {
  const title = article.title || '';
  const desc = article.description || '';
  const source = article.source?.name || '';
  const combined = `${title}\n${desc}\n${source}`;

  const metaAi = Boolean(
    article.verificationMetadata?.aiGeneratedMedia || article.verificationMetadata?.aiFocusedContent,
  );
  const titleHasAiGen = AI_GENERATION_REGEX.test(title);
  const titleHasAiCore = AI_CORE_REGEX.test(title) || /\bAI\b/.test(title);
  const combinedHasAiGen = AI_GENERATION_REGEX.test(combined);
  const combinedHasAiCore = AI_CORE_REGEX.test(combined) || /\bAI\b/.test(source);

  if (NON_AI_GENERAL_NOISE_REGEX.test(title) && !titleHasAiGen && !titleHasAiCore) {
    return false;
  }

  return metaAi || titleHasAiGen || titleHasAiCore || combinedHasAiGen || combinedHasAiCore;
}

/** Generate a fresh numeric seed per page load / manual refresh */
export function createFeedSeed(): number {
  return Math.floor(Math.random() * 2_147_483_646) + 1;
}

/** Fast deterministic PRNG (Mulberry32) */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic Fisher-Yates shuffle keyed by session/refresh seed */
export function seededShuffle<T>(items: T[], seed: number): T[] {
  const copy = [...items];
  const rand = mulberry32(seed);
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function upgradeThumbnailQuality(url: string | null | undefined, videoId?: string | null): string | null {
  const clean = (url || '').trim();
  if (clean && /i\.ytimg\.com\/vi\/([a-zA-Z0-9_-]+)\/(?:default|mqdefault|hqdefault)\.jpg/i.test(clean)) {
    return clean.replace(/\/(default|mqdefault|hqdefault)\.jpg/i, '/hq720.jpg');
  }
  if (!clean && videoId) {
    return `https://i.ytimg.com/vi/${videoId}/hq720.jpg`;
  }
  return clean || null;
}

export function mapNewsItemRow(row: any): MediaNewsArticle {
  const rawCategory = String(row.category || 'verified').toLowerCase();
  const category: NewsFeedCategory = rawCategory === 'ai' ? 'ai' : 'non_ai';
  const mediaType = (row.media_type || 'text') as MediaType;
  const publishedAt = row.published_at || row.created_at || new Date().toISOString();
  const isFresh = Date.now() - Date.parse(publishedAt) < 24 * 60 * 60 * 1000;
  const rawScore = typeof row.confidence_score === 'number' ? row.confidence_score : 86;
  const confidenceScore = Math.max(60, Math.min(99, Math.round(rawScore)));
  const verificationMetadata = (row.verification_metadata || null) as NewsVerificationMetadata | null;
  const rawImage = row.image_url || (mediaType === 'image' ? row.media_url : null) || null;
  const hdImage = upgradeThumbnailQuality(rawImage, row.video_id);
  const directVideoUrl =
    row.video_url ||
    (mediaType === 'long_video' || mediaType === 'short_video' ? row.media_url : undefined) ||
    undefined;

  return {
    id: row.id,
    title: stripHtml(row.title),
    description: row.description ?? row.summary ? stripHtml(row.description ?? row.summary) : null,
    url: row.source_url || row.media_url || '#',
    urlToImage: hdImage,
    publishedAt,
    source: { id: null, name: stripHtml(row.source_name || 'Averia News') },
    author: row.author ? stripHtml(row.author) : null,
    content: row.content || row.summary || row.description ? stripHtml(row.content || row.summary || row.description) : null,
    category: row.topic || category,
    newsCategory: category,
    tier: confidenceScore >= 88 ? 'top' : confidenceScore >= 75 ? 'trending' : 'latest',
    mediaType,
    videoId: row.video_id || undefined,
    videoUrl: directVideoUrl,
    isDebunked: false,
    verdict: 'real',
    confidenceScore,
    evidenceSummary: row.evidence_summary || null,
    verificationMetadata,
    _isUserContent: Boolean(row._isUserContent),
    _source: isFresh ? 'live' : 'archived',
    _fetchedAt: row.created_at || publishedAt,
  };
}

export interface NewsPageResult {
  articles: MediaNewsArticle[];
  hasMore: boolean;
  totalFetched: number;
}

/**
 * Fetches a page of Non-AI (`verified`/`non_ai`) or `AI` items from permanent Supabase `news_items` storage.
 * Uses `offset` & `limit` (default 30) so infinite scroll appends 30 -> 60 -> 90... exhaustively until empty.
 */
export async function fetchNewsItemsPage(params: {
  category: NewsFeedCategory;
  mediaType?: MediaType | 'all';
  offset?: number;
  limit?: number;
  topic?: string;
  seed?: number;
}): Promise<NewsPageResult> {
  const {
    category,
    mediaType = 'all',
    offset = 0,
    limit = FEED_PAGE_SIZE,
    topic,
    seed,
  } = params;

  try {
    let query = supabase
      .from('news_items')
      .select('*')
      .order('published_at', { ascending: false })
      .order('created_at', { ascending: false });

    if (category === 'ai') {
      query = query.eq('category', 'ai');
    } else {
      // Seamless compatibility across existing 'verified' rows and 'non_ai' rows
      query = query.in('category', ['verified', 'non_ai']);
    }

    if (mediaType !== 'all') {
      query = query.eq('media_type', mediaType);
    }

    if (topic && topic !== 'all') {
      query = query.ilike('topic', `%${topic}%`);
    }

    // Request limit + 1 to detect accurately whether more rows exist in Supabase
    const { data, error } = await query.range(offset, offset + limit);
    if (error) {
      console.warn('[newsFeedClient] news_items query error:', error.message);
      return { articles: [], hasMore: false, totalFetched: 0 };
    }

    const rows = Array.isArray(data) ? data : [];
    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    let mapped = sliced.map(mapNewsItemRow).filter(isCleanHighSignalArticle);

    if (category === 'ai') {
      mapped = mapped.filter(isStrictAiArticle);
    } else {
      // Non-AI excludes strict-AI items when marked AI, keeping human/general reporting clean
      mapped = mapped.filter((a) => a.newsCategory !== 'ai');
    }

    if (typeof seed === 'number') {
      mapped = seededShuffle(mapped, seed + offset * 31);
    }

    return {
      articles: mapped,
      hasMore,
      totalFetched: sliced.length,
    };
  } catch (err) {
    console.warn('[newsFeedClient] Unexpected fetchNewsItemsPage error:', err);
    return { articles: [], hasMore: false, totalFetched: 0 };
  }
}

/**
 * Fetches verified user-uploaded news items from `user_data` (instant UI visibility for newly created items).
 */
export async function fetchUserUploadedNews(params?: {
  userId?: string;
  limit?: number;
}): Promise<MediaNewsArticle[]> {
  try {
    let query = (supabase as any)
      .from('user_data')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(params?.limit ?? 60);

    if (params?.userId) {
      query = query.eq('user_id', params.userId);
    }

    const { data, error } = await query;
    if (error || !Array.isArray(data)) return [];

    return data
      .map((row: any) =>
        mapNewsItemRow({
          ...row,
          source_url: row.source_url || row.media_url || `#user-data-${row.id}`,
          description: row.summary,
          content: row.summary,
          source_name: row.source_name || 'Averia Creator',
          published_at: row.created_at,
          _isUserContent: true,
        }),
      )
      .filter(isCleanHighSignalArticle);
  } catch {
    return [];
  }
}

/**
 * Supabase-First Targeted Search across `news_items` + `user_data` using strict relevance
 * matching across title, description, tags, and content, returning up to 100 relevant items.
 */
export async function searchNewsItemsSupabaseFirst(params: {
  query: string;
  category?: NewsFeedCategory | 'all';
  mediaType?: MediaType | 'all';
  topic?: string;
  limit?: number;
}): Promise<MediaNewsArticle[]> {
  const clean = params.query.trim();
  if (!clean) return [];

  const sanitized = clean.replace(/[,%()]/g, ' ').trim();
  const { tokens } = extractSearchTerms(sanitized);
  const limit = params.limit ?? SEARCH_FETCH_TARGET;
  const fetchWindow = Math.max(160, limit * 2);

  const orClauses: string[] = [
    `title.ilike.%${sanitized}%`,
    `description.ilike.%${sanitized}%`,
    `content.ilike.%${sanitized}%`,
    `topic.ilike.%${sanitized}%`,
    `source_name.ilike.%${sanitized}%`,
  ];
  for (const tok of tokens.slice(0, 3)) {
    const safeTok = tok.replace(/[,%()]/g, '').trim();
    if (safeTok.length < 2) continue;
    orClauses.push(`title.ilike.%${safeTok}%`);
    orClauses.push(`description.ilike.%${safeTok}%`);
    orClauses.push(`topic.ilike.%${safeTok}%`);
  }

  try {
    let q = supabase
      .from('news_items')
      .select('*')
      .neq('category', 'debunked')
      .or(orClauses.join(','))
      .order('published_at', { ascending: false })
      .limit(fetchWindow);

    if (params.category === 'ai') {
      q = q.eq('category', 'ai');
    } else if (params.category === 'non_ai' || params.category === 'verified') {
      q = q.in('category', ['verified', 'non_ai']);
    }
    if (params.mediaType && params.mediaType !== 'all') {
      q = q.eq('media_type', params.mediaType);
    }
    if (params.topic && params.topic !== 'all') {
      q = q.ilike('topic', `%${params.topic}%`);
    }

    const userOrClauses = [
      `title.ilike.%${sanitized}%`,
      `summary.ilike.%${sanitized}%`,
      ...tokens.slice(0, 3).map((t) => `title.ilike.%${t}%`),
    ].join(',');

    const [{ data, error }, userRes] = await Promise.all([
      q,
      (supabase as any)
        .from('user_data')
        .select('*')
        .or(userOrClauses)
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

    if (error) {
      console.warn('[newsFeedClient] searchNewsItemsSupabaseFirst error:', error.message);
      return [];
    }

    const userMapped = Array.isArray(userRes?.data)
      ? userRes.data.map((r: any) =>
          mapNewsItemRow({
            ...r,
            source_url: r.source_url || r.media_url || `#user-data-${r.id}`,
            description: r.summary,
            content: r.summary,
            source_name: r.source_name || 'Averia Creator',
            published_at: r.created_at,
            _isUserContent: true,
          }),
        )
      : [];

    const newsMapped = (data || []).map(mapNewsItemRow);
    const merged = [...userMapped, ...newsMapped].filter(isCleanHighSignalArticle);
    const categoryFiltered = params.category === 'ai' ? merged.filter(isStrictAiArticle) : merged;

    // Strict relevance ranking & unrelated card exclusion
    const scored = categoryFiltered
      .map((article) => ({
        article,
        relevance: computeQueryRelevanceScore(article, clean),
      }))
      .filter((entry) => entry.relevance > 0);

    scored.sort((a, b) => {
      if (b.relevance !== a.relevance) return b.relevance - a.relevance;
      return Date.parse(b.article.publishedAt || '') - Date.parse(a.article.publishedAt || '');
    });

    const seen = new Set<string>();
    const topResults: MediaNewsArticle[] = [];
    for (const entry of scored) {
      const key = entry.article.videoId || entry.article.url || entry.article.id;
      if (seen.has(key)) continue;
      seen.add(key);
      topResults.push(entry.article);
      if (topResults.length >= limit) break;
    }

    return topResults;
  } catch (err) {
    console.warn('[newsFeedClient] searchNewsItemsSupabaseFirst exception:', err);
    return [];
  }
}

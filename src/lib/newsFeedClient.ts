import { supabase } from '@/integrations/supabase/client';
import type {
  MediaNewsArticle,
  MediaType,
  NewsFeedCategory,
  NewsVerificationMetadata,
} from '@/types/news-media';

export const FEED_PAGE_SIZE = 30;

const AI_ONLY_REGEX =
  /\b(AI|artificial intelligence|machine learning|deep learning|neural network|LLM|OpenAI|ChatGPT|GPT-[45o]|Anthropic|Claude|DeepMind|Gemini|Midjourney|Sora|Runway|Kling|Veo|Stable Diffusion|ElevenLabs|HeyGen|Suno|Udio|AI[- ]generated|AI[- ]created|AI[- ]avatar|AI[- ]voice|deepfake|generative ai|agentic ai)\b/i;

export function isStrictAiArticle(article: Pick<MediaNewsArticle, 'title' | 'description' | 'source' | 'newsCategory' | 'verificationMetadata'>): boolean {
  if (article.verificationMetadata?.aiGeneratedMedia || article.verificationMetadata?.aiFocusedContent) {
    return true;
  }
  const text = `${article.title || ''} ${article.description || ''} ${article.source?.name || ''}`;
  return AI_ONLY_REGEX.test(text);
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

function mapNewsItemRow(row: any): MediaNewsArticle {
  const category = (row.category || 'verified') as NewsFeedCategory;
  const mediaType = (row.media_type || 'text') as MediaType;
  const publishedAt = row.published_at || row.created_at || new Date().toISOString();
  const isFresh = Date.now() - Date.parse(publishedAt) < 24 * 60 * 60 * 1000;
  const confidenceScore = typeof row.confidence_score === 'number' ? row.confidence_score : 85;
  const verificationMetadata = (row.verification_metadata || null) as NewsVerificationMetadata | null;

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    url: row.source_url,
    urlToImage: row.image_url,
    publishedAt,
    source: { id: null, name: row.source_name || 'Averia News' },
    author: row.author || null,
    content: row.content || row.description || null,
    category: row.topic || category,
    newsCategory: category,
    tier: confidenceScore >= 88 ? 'top' : confidenceScore >= 75 ? 'trending' : 'latest',
    mediaType,
    videoId: row.video_id || undefined,
    videoUrl: row.video_url || undefined,
    isDebunked: category === 'debunked',
    verdict: category === 'debunked' ? 'debunked' : 'real',
    confidenceScore,
    evidenceSummary: row.evidence_summary || null,
    verificationMetadata,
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
 * Fetches a page of verified/debunked/ai items from permanent Supabase `news_items` storage.
 * Uses `offset` & `limit` (default 30) so infinite scroll appends 30 -> 60 -> 90... smoothly.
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
      .eq('category', category)
      .order('published_at', { ascending: false })
      .order('created_at', { ascending: false });

    if (mediaType !== 'all') {
      query = query.eq('media_type', mediaType);
    }

    if (topic && topic !== 'all') {
      query = query.ilike('topic', `%${topic}%`);
    }

    // Request limit + 1 to detect if more rows exist cleanly
    const { data, error } = await query.range(offset, offset + limit);
    if (error) {
      console.warn('[newsFeedClient] news_items query error:', error.message);
      return { articles: [], hasMore: false, totalFetched: 0 };
    }

    const rows = Array.isArray(data) ? data : [];
    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    let mapped = sliced.map(mapNewsItemRow);

    if (category === 'ai') {
      mapped = mapped.filter(isStrictAiArticle);
    }

    if (typeof seed === 'number') {
      // Mix seed with offset so each 30-item batch has fresh randomized order without repeating prior pages
      mapped = seededShuffle(mapped, seed + offset * 31);
    }

    return {
      articles: mapped,
      hasMore,
      totalFetched: mapped.length,
    };
  } catch (err) {
    console.warn('[newsFeedClient] Unexpected fetchNewsItemsPage error:', err);
    return { articles: [], hasMore: false, totalFetched: 0 };
  }
}

/**
 * Supabase-First Search across `news_items` (fast, zero API quota).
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
  const limit = params.limit ?? 60;

  try {
    let q = supabase
      .from('news_items')
      .select('*')
      .or(
        `title.ilike.%${sanitized}%,description.ilike.%${sanitized}%,source_name.ilike.%${sanitized}%,topic.ilike.%${sanitized}%`
      )
      .order('published_at', { ascending: false })
      .limit(limit);

    if (params.category && params.category !== 'all') {
      q = q.eq('category', params.category);
    }
    if (params.mediaType && params.mediaType !== 'all') {
      q = q.eq('media_type', params.mediaType);
    }
    if (params.topic && params.topic !== 'all') {
      q = q.ilike('topic', `%${params.topic}%`);
    }

    const { data, error } = await q;
    if (error) {
      console.warn('[newsFeedClient] searchNewsItemsSupabaseFirst error:', error.message);
      return [];
    }

    return (data || []).map(mapNewsItemRow);
  } catch (err) {
    console.warn('[newsFeedClient] searchNewsItemsSupabaseFirst exception:', err);
    return [];
  }
}

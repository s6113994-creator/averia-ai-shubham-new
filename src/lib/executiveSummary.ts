import { askAveria } from '@/lib/averiaChat';
import { buildGroundedExecutiveSummary, clampToWordRange, countWords, stripHtml } from '@/lib/text';
import type { MediaNewsArticle } from '@/types/news-media';

const STORAGE_PREFIX = 'averia.execSummary.v1.';
const memoryCache = new Map<string, string>();
const inFlight = new Map<string, Promise<string>>();

function summaryKey(article: MediaNewsArticle): string {
  return (article.url && article.url !== '#' ? article.url : article.videoId || article.id || article.title).trim();
}

export function getCachedExecutiveSummary(article: MediaNewsArticle): string | null {
  const key = summaryKey(article);
  const mem = memoryCache.get(key);
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${key.slice(0, 180)}`);
    if (raw) {
      memoryCache.set(key, raw);
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveCachedExecutiveSummary(article: MediaNewsArticle, summary: string) {
  const key = summaryKey(article);
  memoryCache.set(key, summary);
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${key.slice(0, 180)}`, summary);
  } catch {
    // ignore storage quota
  }
}

/**
 * Returns an immediate grounded summary (150–250 words) synchronously so UI never blocks,
 * then enriches short items asynchronously via the existing Averia AI pipeline and caches cleanly.
 */
export function getImmediateExecutiveSummary(article: MediaNewsArticle): string {
  const cached = getCachedExecutiveSummary(article);
  if (cached && countWords(cached) >= 135) return cached;
  return buildGroundedExecutiveSummary(article);
}

export async function enrichExecutiveSummary(article: MediaNewsArticle): Promise<string> {
  const cached = getCachedExecutiveSummary(article);
  if (cached && countWords(cached) >= 145) return cached;

  const key = summaryKey(article);
  const existingReq = inFlight.get(key);
  if (existingReq) return existingReq;

  const rawTextCount = countWords(`${article.description || ''} ${article.content || ''}`);
  // Already detailed enough (>= 150 words) — build grounded 150-250 word paragraph & cache immediately
  if (rawTextCount >= 150) {
    const built = buildGroundedExecutiveSummary(article);
    saveCachedExecutiveSummary(article, built);
    return built;
  }

  const req = (async () => {
    try {
      const prompt = [
        'Write a single cohesive, factual 165-225 word executive summary paragraph for the following news item.',
        'Cover: (1) what the item/video/image/text is about, (2) every key claim, fact, or point stated, and (3) broader context and key takeaway.',
        'Do not use bullet points, markdown headings, or disclaimers about word count. Write plain editorial prose.',
        '',
        `Title: ${stripHtml(article.title)}`,
        `Source: ${article.source?.name || 'Unknown'}`,
        `Category: ${article.newsCategory === 'ai' ? 'AI Assist' : 'Trusted'} (${article.mediaType})`,
        article.description ? `Description: ${stripHtml(article.description)}` : '',
        article.content ? `Body: ${stripHtml(article.content).slice(0, 1800)}` : '',
        article.evidenceSummary ? `Verification Notes: ${stripHtml(article.evidenceSummary)}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const aiText = stripHtml(await askAveria([{ role: 'user', content: prompt }]));
      const words = countWords(aiText);
      if (words >= 130) {
        const finalSummary = clampToWordRange(aiText, 245);
        saveCachedExecutiveSummary(article, finalSummary);
        return finalSummary;
      }
    } catch {
      // quota/network safe fallback below
    }
    const fallback = buildGroundedExecutiveSummary(article);
    saveCachedExecutiveSummary(article, fallback);
    return fallback;
  })().finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, req);
  return req;
}

import { assessAiContentSignals } from './aiClassifier.js';
import { buildYouTubeRssUrl, getAllCuratedChannels } from './curatedChannels.js';
import { getAdminSupabaseClient, loadPipelineKeys } from './envKeys.js';
import { upsertVerifiedNewsItems } from './runDailySync.js';
import type { NewsMediaType, RawNewsCandidate, VerifiedNewsItem } from './types.js';
import { verifyCandidatesWithGenesis10 } from './verificationEngine.js';

export const SEARCH_FETCH_TARGET = 100;
const SEARCH_TIMEOUT_MS = 5_000;

async function fetchTimed(url: string, init: RequestInit = {}, ms = SEARCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function isValidHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function parseIsoDurationSeconds(iso: string): number {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return parseInt(m[1] || '0', 10) * 3600 + parseInt(m[2] || '0', 10) * 60 + parseInt(m[3] || '0', 10);
}

function stripCdataAndTags(raw: string): string {
  const clean = (raw || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
  return clean
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreCandidateRelevance(candidate: RawNewsCandidate, query: string): number {
  const phrase = query.trim().toLowerCase().replace(/\s+/g, ' ');
  const tokens = phrase
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !['the', 'and', 'for', 'news', 'ji', 'video', 'shorts'].includes(t));
  const activeTokens = tokens.length > 0 ? tokens : phrase.split(/\s+/).filter(Boolean);
  const title = (candidate.title || '').toLowerCase();
  const desc = (candidate.description || '').toLowerCase();
  const body = (candidate.content || '').toLowerCase();

  let score = 0;
  if (title.includes(phrase)) score += 100;
  else if (desc.includes(phrase) || body.includes(phrase)) score += 50;

  let hits = 0;
  for (const tok of activeTokens) {
    if (title.includes(tok)) {
      score += 35;
      hits += 1;
    } else if (desc.includes(tok) || body.includes(tok)) {
      score += 14;
      hits += 1;
    }
  }
  return hits === 0 && score === 0 ? 0 : score;
}

async function fetchNewsApiQueryWithKeys(
  searchQuery: string,
  keys: string[],
  startIndex: number,
  errors: string[],
  maxImages = 20,
): Promise<{ items: RawNewsCandidate[]; nextKeyIndex: number }> {
  if (keys.length === 0) return { items: [], nextKeyIndex: 0 };
  for (let offset = 0; offset < keys.length; offset++) {
    const idx = (startIndex + offset) % keys.length;
    const key = keys[idx];
    try {
      const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(searchQuery)}&sortBy=relevancy&pageSize=50`;
      const res = await fetchTimed(url, { headers: { 'X-Api-Key': key, Accept: 'application/json' } });
      if (!res.ok) {
        if ([401, 403, 426, 429, 500, 502, 503].includes(res.status)) continue;
        return { items: [], nextKeyIndex: (idx + 1) % keys.length };
      }
      const data = await res.json();
      const articles = Array.isArray(data.articles) ? data.articles : [];
      const results: RawNewsCandidate[] = [];
      let imageCount = 0;
      for (const a of articles) {
        if (!isValidHttpUrl(a?.url) || !a?.title || a.title === '[Removed]') continue;
        const hasImg = isValidHttpUrl(a?.urlToImage);
        const useImage = hasImg && imageCount < maxImages;
        if (useImage) imageCount += 1;
        const mediaType: NewsMediaType = useImage ? 'image' : 'text';
        const aiCheck = assessAiContentSignals({
          title: a.title,
          description: a.description,
          content: a.content,
          sourceName: a.source?.name,
        });
        results.push({
          sourceUrl: a.url.trim(),
          title: String(a.title).trim(),
          description: a.description ? String(a.description).slice(0, 500) : null,
          content: a.content ? String(a.content).slice(0, 1500) : a.description || null,
          imageUrl: hasImg ? a.urlToImage.trim() : null,
          videoId: null,
          videoUrl: null,
          sourceName: a.source?.name || 'News Outlet',
          author: a.author ? String(a.author).slice(0, 120) : null,
          topic: aiCheck.qualifiesForAiTab ? 'ai' : 'search',
          mediaType,
          ingestionBase: 'newsapi',
          publishedAt: a.publishedAt && !Number.isNaN(Date.parse(a.publishedAt))
            ? new Date(a.publishedAt).toISOString()
            : new Date().toISOString(),
          aiHint: aiCheck.qualifiesForAiTab,
        });
      }
      return { items: results, nextKeyIndex: (idx + 1) % keys.length };
    } catch (err) {
      errors.push(`Search NewsAPI key #${idx + 1}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { items: [], nextKeyIndex: startIndex };
}

async function fetchLiveNewsApiSearch(query: string, keys: string[], errors: string[]): Promise<RawNewsCandidate[]> {
  if (keys.length === 0) return [];
  const primary = await fetchNewsApiQueryWithKeys(query, keys, 0, errors, 14);
  const indiaQuery = `(${query}) AND (India OR Hindi OR Bharat)`;
  const india = await fetchNewsApiQueryWithKeys(indiaQuery, keys, primary.nextKeyIndex, errors, 10);
  return [...primary.items, ...india.items];
}

async function fetchLiveYouTubeSearch(query: string, apiKey: string, errors: string[]): Promise<RawNewsCandidate[]> {
  if (!apiKey) return [];
  const hasHindiScript = /[\u0900-\u097F]/.test(query);
  const discovered = new Map<string, { snippet: any; expectedType: 'long_video' | 'short_video' }>();
  const specs: Array<{
    q: string;
    duration: 'medium' | 'short';
    expectedType: 'long_video' | 'short_video';
    maxResults: number;
    lang: string;
  }> = [
    { q: query, duration: 'medium', expectedType: 'long_video', maxResults: 20, lang: hasHindiScript ? 'hi' : 'en' },
    { q: `${query} #shorts`, duration: 'short', expectedType: 'short_video', maxResults: 15, lang: hasHindiScript ? 'hi' : 'en' },
    { q: `${query} Hindi India news`, duration: 'medium', expectedType: 'long_video', maxResults: 15, lang: 'hi' },
    { q: `${query} India Hindi #shorts`, duration: 'short', expectedType: 'short_video', maxResults: 10, lang: 'hi' },
  ];

  for (const spec of specs) {
    try {
      const params = new URLSearchParams({
        part: 'snippet',
        q: spec.q,
        type: 'video',
        maxResults: String(spec.maxResults),
        order: 'relevance',
        regionCode: 'IN',
        relevanceLanguage: spec.lang,
        videoDuration: spec.duration,
        videoEmbeddable: 'true',
        safeSearch: 'moderate',
        key: apiKey,
      });
      const res = await fetchTimed(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`);
      if (!res.ok) {
        errors.push(`Search YouTube HTTP ${res.status}`);
        if (res.status === 403 || res.status === 429) break;
        continue;
      }
      const data = await res.json();
      for (const item of data.items || []) {
        const vid = item?.id?.videoId;
        if (vid && !discovered.has(vid)) {
          discovered.set(vid, { snippet: item.snippet || {}, expectedType: spec.expectedType });
        }
      }
    } catch (err) {
      errors.push(`Search YouTube error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const videoIds = Array.from(discovered.keys());
  const durationMap = new Map<string, number>();
  const nonEmbeddableIds = new Set<string>();
  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50);
    try {
      const params = new URLSearchParams({
        part: 'contentDetails,status',
        id: batch.join(','),
        key: apiKey,
      });
      const res = await fetchTimed(`https://www.googleapis.com/youtube/v3/videos?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        for (const item of data.items || []) {
          if (item?.id) {
            durationMap.set(item.id, parseIsoDurationSeconds(item?.contentDetails?.duration || ''));
            if (item?.status?.embeddable === false) {
              nonEmbeddableIds.add(item.id);
            }
          }
        }
      }
    } catch {
      // fallback to expectedType
    }
  }

  const results: RawNewsCandidate[] = [];
  for (const [videoId, { snippet, expectedType }] of discovered.entries()) {
    if (nonEmbeddableIds.has(videoId)) continue;
    const title = String(snippet.title || '').trim();
    if (!title) continue;
    const description = snippet.description ? String(snippet.description).slice(0, 400) : null;
    const secs = durationMap.get(videoId) || 0;
    const isShort = secs > 0 ? secs <= 90 : expectedType === 'short_video';
    const mediaType: NewsMediaType = isShort ? 'short_video' : 'long_video';
    const sourceUrl = isShort ? `https://www.youtube.com/shorts/${videoId}` : `https://www.youtube.com/watch?v=${videoId}`;
    const imageUrl =
      snippet.thumbnails?.high?.url ||
      snippet.thumbnails?.medium?.url ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const aiCheck = assessAiContentSignals({ title, description, sourceName: snippet.channelTitle });

    results.push({
      sourceUrl,
      title,
      description,
      content: description,
      imageUrl,
      videoId,
      videoUrl: sourceUrl,
      sourceName: snippet.channelTitle || 'YouTube',
      author: snippet.channelTitle || null,
      topic: aiCheck.qualifiesForAiTab ? 'ai' : 'search',
      mediaType,
      ingestionBase: 'youtube_api',
      publishedAt: snippet.publishedAt && !Number.isNaN(Date.parse(snippet.publishedAt))
        ? new Date(snippet.publishedAt).toISOString()
        : new Date().toISOString(),
      aiHint: aiCheck.qualifiesForAiTab,
      channelId: snippet.channelId,
    });
  }

  return results;
}

async function fetchCuratedYouTubeRssSearch(query: string, extraIds: string[]): Promise<RawNewsCandidate[]> {
  const channels = getAllCuratedChannels(extraIds);
  const results: RawNewsCandidate[] = [];
  const CONCURRENCY = 10;

  for (let i = 0; i < channels.length; i += CONCURRENCY) {
    const batch = channels.slice(i, i + CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map(async (ch) => {
        const res = await fetchTimed(buildYouTubeRssUrl(ch.channelId), { headers: { Accept: 'application/xml, text/xml' } }, 3_500);
        if (!res.ok) return [];
        const xml = await res.text();
        const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) || [];
        const matched: RawNewsCandidate[] = [];
        for (const entry of entries) {
          const videoId = stripCdataAndTags(entry.match(/<yt:videoId>([\s\S]*?)<\/yt:videoId>/i)?.[1] || '');
          const title = stripCdataAndTags(entry.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '');
          const description = stripCdataAndTags(entry.match(/<media:description>([\s\S]*?)<\/media:description>/i)?.[1] || '');
          const publishedAtRaw = stripCdataAndTags(entry.match(/<published>([\s\S]*?)<\/published>/i)?.[1] || '');
          const hrefMatch = entry.match(/<link[^>]*href="([^"]+)"/i)?.[1] || '';
          if (!videoId || !title) continue;

          const isShort = hrefMatch.includes('/shorts/') || /#shorts\b/i.test(`${title} ${description}`);
          const sourceUrl = isShort
            ? `https://www.youtube.com/shorts/${videoId}`
            : `https://www.youtube.com/watch?v=${videoId}`;
          const candidate: RawNewsCandidate = {
            sourceUrl,
            title,
            description: description ? description.slice(0, 400) : null,
            content: description ? description.slice(0, 1000) : null,
            imageUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            videoId,
            videoUrl: sourceUrl,
            sourceName: ch.name,
            author: ch.name,
            topic: ch.aiFocused ? 'ai' : 'search',
            mediaType: isShort ? 'short_video' : 'long_video',
            ingestionBase: 'youtube_rss',
            publishedAt: publishedAtRaw && !Number.isNaN(Date.parse(publishedAtRaw))
              ? new Date(publishedAtRaw).toISOString()
              : new Date().toISOString(),
            aiHint: Boolean(ch.aiFocused),
            channelId: ch.channelId,
          };
          if (scoreCandidateRelevance(candidate, query) > 0) {
            matched.push(candidate);
          }
        }
        return matched;
      }),
    );
    for (const s of settled) {
      if (s.status === 'fulfilled') results.push(...s.value);
    }
  }
  return results;
}

async function fetchGoogleNewsRssLocale(query: string, hl: string, gl: string, ceid: string): Promise<RawNewsCandidate[]> {
  try {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${hl}&gl=${gl}&ceid=${ceid}`;
    const res = await fetchTimed(url, { headers: { Accept: 'application/xml, text/xml' } });
    if (!res.ok) return [];
    const xml = await res.text();
    const entries = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
    const items: RawNewsCandidate[] = [];

    for (const entry of entries.slice(0, 25)) {
      const title = stripCdataAndTags(entry.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '');
      const link = stripCdataAndTags(entry.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '');
      const desc = stripCdataAndTags(entry.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || '');
      const pubDate = stripCdataAndTags(entry.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '');
      const sourceName = stripCdataAndTags(entry.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '') || 'Google News';
      if (!title || !isValidHttpUrl(link)) continue;

      const aiCheck = assessAiContentSignals({ title, description: desc, sourceName });
      items.push({
        sourceUrl: link,
        title,
        description: desc || title,
        content: desc || title,
        imageUrl: null,
        videoId: null,
        videoUrl: null,
        sourceName,
        author: sourceName,
        topic: aiCheck.qualifiesForAiTab ? 'ai' : 'search',
        mediaType: 'text',
        ingestionBase: 'newsapi',
        publishedAt: pubDate && !Number.isNaN(Date.parse(pubDate))
          ? new Date(pubDate).toISOString()
          : new Date().toISOString(),
        aiHint: aiCheck.qualifiesForAiTab,
      });
    }
    return items;
  } catch {
    return [];
  }
}

async function fetchGoogleNewsRssFallback(query: string): Promise<RawNewsCandidate[]> {
  const [indiaEn, indiaHi, globalEn] = await Promise.all([
    fetchGoogleNewsRssLocale(query, 'en-IN', 'IN', 'IN:en'),
    fetchGoogleNewsRssLocale(query, 'hi', 'IN', 'IN:hi'),
    fetchGoogleNewsRssLocale(query, 'en-US', 'US', 'US:en'),
  ]);
  return [...indiaEn, ...indiaHi, ...globalEn];
}

export interface SearchSyncResult {
  ok: boolean;
  query: string;
  fetched: number;
  verifiedCount: number;
  upsertedCount: number;
  items: VerifiedNewsItem[];
  errors: string[];
}

export async function runLiveSearchSync(rawQuery: string, maxItems = SEARCH_FETCH_TARGET): Promise<SearchSyncResult> {
  const query = rawQuery.trim();
  const errors: string[] = [];
  if (!query) {
    return { ok: false, query: '', fetched: 0, verifiedCount: 0, upsertedCount: 0, items: [], errors: ['Empty query'] };
  }

  const supabase = getAdminSupabaseClient();
  const keys = await loadPipelineKeys(supabase);

  const [newsItems, ytItems, curatedRssItems] = await Promise.all([
    fetchLiveNewsApiSearch(query, keys.newsApiKeys, errors),
    fetchLiveYouTubeSearch(query, keys.youtubeApiKey, errors),
    fetchCuratedYouTubeRssSearch(query, keys.extraYtChannelIds),
  ]);

  let combined = [...ytItems, ...curatedRssItems, ...newsItems];
  if (combined.length < maxItems) {
    const rssItems = await fetchGoogleNewsRssFallback(query);
    combined = [...combined, ...rssItems];
  }

  // Filter strictly for query relevance, deduplicate by sourceUrl/videoId, and limit up to maxItems (100)
  const scoredCandidates = combined
    .map((c) => ({ c, score: scoreCandidateRelevance(c, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  const seenUrls = new Set<string>();
  const seenVideos = new Set<string>();
  const deduped: RawNewsCandidate[] = [];
  for (const { c } of scoredCandidates) {
    if (seenUrls.has(c.sourceUrl)) continue;
    if (c.videoId && seenVideos.has(c.videoId)) continue;
    seenUrls.add(c.sourceUrl);
    if (c.videoId) seenVideos.add(c.videoId);
    deduped.push(c);
    if (deduped.length >= maxItems) break;
  }

  const verifiedItems = await verifyCandidatesWithGenesis10(deduped, keys, {
    timeBudgetMs: 42_000,
    maxAiItemsPerRun: maxItems,
  });

  const upsertRes = await upsertVerifiedNewsItems(verifiedItems);
  if (upsertRes.error) {
    errors.push(`Supabase upsert warning: ${upsertRes.error}`);
  }

  return {
    ok: true,
    query,
    fetched: deduped.length,
    verifiedCount: verifiedItems.length,
    upsertedCount: upsertRes.upsertedCount,
    items: verifiedItems,
    errors,
  };
}

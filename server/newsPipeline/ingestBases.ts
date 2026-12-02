import { assessAiContentSignals } from './aiClassifier.js';
import { buildYouTubeRssUrl, getAllCuratedChannels, type CuratedYouTubeChannel } from './curatedChannels.js';
import type { PipelineKeys } from './envKeys.js';
import type { IngestionBase, NewsMediaType, RawNewsCandidate } from './types.js';

const FETCH_TIMEOUT_MS = 5_000;

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

function extractAttr(block: string, tag: string, attr: string): string {
  const re = new RegExp(`<${tag}[^>]*\\s${attr}=["']([^"']+)["'][^>]*\\/?>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

function parseIsoDurationSeconds(iso: string): number {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return parseInt(m[1] || '0', 10) * 3600 + parseInt(m[2] || '0', 10) * 60 + parseInt(m[3] || '0', 10);
}

function isValidHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isValidImageUrl(url: string | null | undefined): url is string {
  if (!isValidHttpUrl(url)) return false;
  const lower = url.toLowerCase();
  if (lower.includes('pixel.') || lower.includes('1x1') || lower.endsWith('.svg')) return false;
  return true;
}

function normalizePublishedAt(raw: string | null | undefined): string {
  if (!raw) return new Date().toISOString();
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return new Date().toISOString();
  // Clamp unreasonable future dates slightly past now
  if (ms > Date.now() + 2 * 60 * 60 * 1000) return new Date().toISOString();
  return new Date(ms).toISOString();
}

function isLowQualityNoise(title: string, desc: string | null): boolean {
  const t = title.toLowerCase();
  const d = (desc || '').toLowerCase();
  if (!t || t === '[removed]' || t.length < 8) return true;
  const spamMarkers = ['whatsapp status', 'shayari', 'lottery winner', 'free diamonds', 'mod apk'];
  return spamMarkers.some((m) => t.includes(m) || d.includes(m));
}

// ============================================================================
// BASE 1: YOUTUBE DATA API v3 (1 Single Active Key — Quota-Safe)
// ============================================================================

interface YtQuerySpec {
  q: string;
  duration: 'long' | 'medium' | 'short';
  expectedMediaType: 'long_video' | 'short_video';
  topic: string;
  aiHint?: boolean;
  debunkHint?: boolean;
  maxResults: number;
}

const BASE_1_YOUTUBE_QUERIES: YtQuerySpec[] = [
  {
    q: 'breaking world news technology update today',
    duration: 'medium',
    expectedMediaType: 'long_video',
    topic: 'news',
    maxResults: 25,
  },
  {
    q: 'new technology science breakthrough documentary explained',
    duration: 'long',
    expectedMediaType: 'long_video',
    topic: 'education',
    maxResults: 25,
  },
  {
    q: 'AI generated video short film OR Sora Runway Veo AI news',
    duration: 'medium',
    expectedMediaType: 'long_video',
    topic: 'ai',
    aiHint: true,
    maxResults: 20,
  },
  {
    q: '"fact check" OR "fake news debunked" OR "viral claim debunked" explained',
    duration: 'medium',
    expectedMediaType: 'long_video',
    topic: 'fact-check',
    debunkHint: true,
    maxResults: 15,
  },
  {
    q: 'trending news technology science explained #shorts',
    duration: 'short',
    expectedMediaType: 'short_video',
    topic: 'education',
    maxResults: 25,
  },
  {
    q: 'AI generated #shorts OR AI animation #shorts OR AI avatar news',
    duration: 'short',
    expectedMediaType: 'short_video',
    topic: 'ai',
    aiHint: true,
    maxResults: 25,
  },
  {
    q: '"fact check" OR "debunked" OR "hoax exposed" #shorts',
    duration: 'short',
    expectedMediaType: 'short_video',
    topic: 'fact-check',
    debunkHint: true,
    maxResults: 15,
  },
];

export async function ingestBase1YouTubeApi(
  youtubeApiKey: string,
  errors: string[]
): Promise<RawNewsCandidate[]> {
  if (!youtubeApiKey) {
    errors.push('Base 1 skipped: YOUTUBE_API_KEY not configured.');
    return [];
  }

  const publishedAfter = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const discoveredByVideoId = new Map<string, { spec: YtQuerySpec; snippet: any }>();

  for (const spec of BASE_1_YOUTUBE_QUERIES) {
    try {
      const params = new URLSearchParams({
        part: 'snippet',
        q: spec.q,
        type: 'video',
        maxResults: String(spec.maxResults),
        order: 'date',
        relevanceLanguage: 'en',
        publishedAfter,
        videoDuration: spec.duration,
        safeSearch: 'moderate',
        key: youtubeApiKey,
      });

      const res = await fetchWithTimeout(
        `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
        { headers: { Accept: 'application/json' } }
      );

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        errors.push(`Base 1 YouTube query "${spec.q}" HTTP ${res.status}: ${errBody.slice(0, 140)}`);
        if (res.status === 403 || res.status === 429) break; // Respect single-key quota limit immediately
        continue;
      }

      const data = await res.json();
      for (const item of data.items || []) {
        const videoId = item?.id?.videoId;
        if (videoId && !discoveredByVideoId.has(videoId)) {
          discoveredByVideoId.set(videoId, { spec, snippet: item.snippet || {} });
        }
      }
    } catch (err) {
      errors.push(`Base 1 YouTube query error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Enrich durations via videos.list (only 1 quota unit per 50 videos)
  const videoIds = Array.from(discoveredByVideoId.keys());
  const durationMap = new Map<string, number>();
  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50);
    try {
      const params = new URLSearchParams({
        part: 'contentDetails',
        id: batch.join(','),
        key: youtubeApiKey,
      });
      const res = await fetchWithTimeout(`https://www.googleapis.com/youtube/v3/videos?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        for (const item of data.items || []) {
          const secs = parseIsoDurationSeconds(item?.contentDetails?.duration || '');
          if (item?.id) durationMap.set(item.id, secs);
        }
      }
    } catch {
      // Non-fatal; fallback to expectedMediaType
    }
  }

  const candidates: RawNewsCandidate[] = [];
  for (const [videoId, { spec, snippet }] of discoveredByVideoId.entries()) {
    const title = (snippet.title || '').trim();
    const description = snippet.description ? String(snippet.description).slice(0, 500) : null;
    if (isLowQualityNoise(title, description)) continue;

    const secs = durationMap.get(videoId) || 0;
    const isShort =
      secs > 0
        ? secs <= 90
        : spec.expectedMediaType === 'short_video' ||
          /#shorts\b/i.test(`${title} ${description || ''}`);

    const mediaType: NewsMediaType = isShort ? 'short_video' : 'long_video';
    const sourceUrl = isShort
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}`;
    const imageUrl =
      snippet.thumbnails?.maxres?.url ||
      snippet.thumbnails?.high?.url ||
      snippet.thumbnails?.medium?.url ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    const aiCheck = assessAiContentSignals({
      title,
      description,
      sourceName: snippet.channelTitle,
      aiHint: spec.aiHint,
      topic: spec.topic,
    });

    candidates.push({
      sourceUrl,
      title,
      description,
      content: description,
      imageUrl,
      videoId,
      videoUrl: sourceUrl,
      sourceName: snippet.channelTitle || 'YouTube',
      author: snippet.channelTitle || null,
      topic: aiCheck.qualifiesForAiTab ? 'ai' : spec.topic,
      mediaType,
      ingestionBase: 'youtube_api',
      publishedAt: normalizePublishedAt(snippet.publishedAt),
      aiHint: aiCheck.qualifiesForAiTab,
      debunkHint: Boolean(spec.debunkHint),
      channelId: snippet.channelId,
    });
  }

  return candidates;
}

// ============================================================================
// BASE 2: CURATED YOUTUBE CHANNEL RSS FEEDS (0 Quota)
// ============================================================================

export function parseYouTubeRssXml(xml: string, channel: CuratedYouTubeChannel): RawNewsCandidate[] {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) || [];
  const results: RawNewsCandidate[] = [];

  for (const entry of entries.slice(0, 8)) {
    const videoId = extractTag(entry, 'yt:videoId');
    const title = extractTag(entry, 'title');
    if (!videoId || !title) continue;

    const description = extractTag(entry, 'media:description').slice(0, 500) || null;
    if (isLowQualityNoise(title, description)) continue;

    const linkHref = extractAttr(entry, 'link', 'href');
    const publishedRaw = extractTag(entry, 'published') || extractTag(entry, 'updated');
    const authorName = extractTag(entry, 'name') || channel.name;
    const thumbUrl =
      extractAttr(entry, 'media:thumbnail', 'url') ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    const isShort =
      linkHref.includes('/shorts/') ||
      /#shorts\b/i.test(title) ||
      /#shorts\b/i.test(description || '');

    const mediaType: NewsMediaType = isShort ? 'short_video' : 'long_video';
    const sourceUrl = isShort
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}`;

    const aiCheck = assessAiContentSignals({
      title,
      description,
      sourceName: authorName,
      aiHint: channel.aiFocused,
      topic: channel.topic,
    });

    const isRssDebunk = /\b(fact[- ]?check|debunk(?:ed|s)?|hoax exposed|fake news|viral claim false)\b/i.test(
      `${title} ${description || ''}`
    );

    results.push({
      sourceUrl,
      title,
      description,
      content: description,
      imageUrl: thumbUrl,
      videoId,
      videoUrl: sourceUrl,
      sourceName: authorName || channel.name,
      author: authorName || channel.name,
      topic: aiCheck.qualifiesForAiTab ? 'ai' : channel.topic,
      mediaType,
      ingestionBase: 'youtube_rss',
      publishedAt: normalizePublishedAt(publishedRaw),
      aiHint: aiCheck.qualifiesForAiTab,
      debunkHint: isRssDebunk,
      channelId: channel.channelId,
    });
  }

  return results;
}

export async function ingestBase2YouTubeRss(
  extraChannelIds: string[],
  errors: string[]
): Promise<RawNewsCandidate[]> {
  const channels = getAllCuratedChannels(extraChannelIds);
  const allCandidates: RawNewsCandidate[] = [];
  const BATCH_SIZE = 20;

  for (let i = 0; i < channels.length; i += BATCH_SIZE) {
    const batch = channels.slice(i, i + BATCH_SIZE);
    const settled = await Promise.allSettled(
      batch.map(async (channel) => {
        const res = await fetchWithTimeout(buildYouTubeRssUrl(channel.channelId), {
          headers: { Accept: 'application/atom+xml, application/xml, text/xml' },
        }, 4_500);
        if (!res.ok) {
          throw new Error(`RSS ${channel.name} (${channel.channelId}) HTTP ${res.status}`);
        }
        const xml = await res.text();
        return parseYouTubeRssXml(xml, channel);
      })
    );

    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') {
        allCandidates.push(...outcome.value);
      } else {
        errors.push(`Base 2 RSS warning: ${outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)}`);
      }
    }
  }

  return allCandidates;
}

// ============================================================================
// BASE 3: NEWSAPI ROTATION ACROSS EXISTING 4 KEYS
// ============================================================================

interface NewsApiQuerySpec {
  q: string;
  topic: string;
  pageSize: number;
  aiHint?: boolean;
  debunkHint?: boolean;
}

const BASE_3_NEWSAPI_QUERIES: NewsApiQuerySpec[] = [
  {
    q: '(breaking news OR global headlines OR India news) NOT crypto',
    topic: 'general',
    pageSize: 55,
  },
  {
    q: '(new technology OR semiconductor OR quantum computing OR robotics OR space tech)',
    topic: 'technology',
    pageSize: 55,
  },
  {
    q: '(science discovery OR NASA OR ISRO OR climate research OR medical breakthrough OR education)',
    topic: 'education',
    pageSize: 55,
  },
  {
    q: '("artificial intelligence" OR "AI generated" OR OpenAI OR DeepMind OR Anthropic OR "AI model" OR "generative AI")',
    topic: 'ai',
    pageSize: 55,
    aiHint: true,
  },
  {
    q: '("fact check" OR "misinformation debunked" OR "viral claim false" OR "deepfake debunked")',
    topic: 'fact-check',
    pageSize: 30,
    debunkHint: true,
  },
];

async function fetchNewsApiWithRotation(
  keys: string[],
  startIndex: number,
  querySpec: NewsApiQuerySpec,
  errors: string[]
): Promise<{ articles: any[]; nextIndex: number }> {
  if (keys.length === 0) return { articles: [], nextIndex: 0 };

  const fromDate = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString().slice(0, 10);

  for (let offset = 0; offset < keys.length; offset++) {
    const idx = (startIndex + offset) % keys.length;
    const apiKey = keys[idx];
    try {
      const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(querySpec.q)}&from=${fromDate}&sortBy=publishedAt&language=en&pageSize=${querySpec.pageSize}`;
      const res = await fetchWithTimeout(url, {
        headers: { 'X-Api-Key': apiKey, Accept: 'application/json' },
      });

      if (res.ok) {
        const data = await res.json();
        return {
          articles: Array.isArray(data.articles) ? data.articles : [],
          nextIndex: (idx + 1) % keys.length,
        };
      }

      const text = await res.text().catch(() => '');
      errors.push(`Base 3 NewsAPI key #${idx + 1} HTTP ${res.status}: ${text.slice(0, 120)}`);
      if ([401, 403, 426, 429, 500, 502, 503].includes(res.status)) {
        continue;
      }
      return { articles: [], nextIndex: (idx + 1) % keys.length };
    } catch (err) {
      errors.push(`Base 3 NewsAPI key #${idx + 1} error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { articles: [], nextIndex: (startIndex + 1) % keys.length };
}

export async function ingestBase3NewsApi(
  newsApiKeys: string[],
  errors: string[]
): Promise<RawNewsCandidate[]> {
  if (newsApiKeys.length === 0) {
    errors.push('Base 3 skipped: No NewsAPI keys found.');
    return [];
  }

  let keyCursor = 0;
  const rawCollected: Array<{ spec: NewsApiQuerySpec; article: any }> = [];

  for (const spec of BASE_3_NEWSAPI_QUERIES) {
    const res = await fetchNewsApiWithRotation(newsApiKeys, keyCursor, spec, errors);
    keyCursor = res.nextIndex;
    for (const article of res.articles) {
      rawCollected.push({ spec, article });
    }
  }

  // Deduplicate and balance ~100 image + ~100 text articles
  const seenUrls = new Set<string>();
  const validItems: Array<{ spec: NewsApiQuerySpec; article: any; hasValidImage: boolean }> = [];

  for (const entry of rawCollected) {
    const a = entry.article;
    if (!isValidHttpUrl(a?.url) || seenUrls.has(a.url)) continue;
    const title = (a?.title || '').trim();
    const desc = a?.description ? String(a.description).trim() : null;
    if (isLowQualityNoise(title, desc)) continue;
    if (!desc && !a?.content) continue;

    seenUrls.add(a.url);
    validItems.push({
      spec: entry.spec,
      article: a,
      hasValidImage: isValidImageUrl(a.urlToImage),
    });
  }

  // Assign mediaType: valid image articles split nicely into ~50% image / ~50% text if needed,
  // while image-less articles are strictly 'text'
  let imageCount = 0;
  let textCount = 0;
  const TARGET_PER_TYPE = 105;

  const candidates: RawNewsCandidate[] = [];
  for (const { spec, article, hasValidImage } of validItems) {
    let mediaType: NewsMediaType = 'text';
    if (hasValidImage && imageCount < TARGET_PER_TYPE) {
      // Balance image vs text evenly once we have plenty of image-backed stories
      if (textCount < imageCount && imageCount >= 40) {
        mediaType = 'text';
      } else {
        mediaType = 'image';
      }
    }
    if (mediaType === 'image') imageCount++;
    else textCount++;

    const aiCheck = assessAiContentSignals({
      title: article.title,
      description: article.description,
      content: article.content,
      sourceName: article.source?.name,
      aiHint: spec.aiHint,
      topic: spec.topic,
    });

    candidates.push({
      sourceUrl: article.url.trim(),
      title: String(article.title).trim(),
      description: article.description ? String(article.description).slice(0, 600) : null,
      content: article.content ? String(article.content).slice(0, 2000) : article.description || null,
      imageUrl: hasValidImage ? article.urlToImage.trim() : null,
      videoId: null,
      videoUrl: null,
      sourceName: article.source?.name || 'News Outlet',
      author: article.author ? String(article.author).slice(0, 120) : null,
      topic: aiCheck.qualifiesForAiTab ? 'ai' : spec.topic,
      mediaType,
      ingestionBase: 'newsapi',
      publishedAt: normalizePublishedAt(article.publishedAt),
      aiHint: aiCheck.qualifiesForAiTab,
      debunkHint: spec.debunkHint,
    });
  }

  return candidates;
}

// ============================================================================
// COMBINED 3-BASE ORCHESTRATION & ~400/DAY BALANCING
// ============================================================================

export function balanceAndDeduplicateCandidates(
  allCandidates: RawNewsCandidate[],
  targetTotal = 400
): RawNewsCandidate[] {
  const seenUrl = new Set<string>();
  const seenVideoId = new Set<string>();
  const unique: RawNewsCandidate[] = [];

  // Sort newest first, prioritizing AI & educational/tech diversity
  const sorted = [...allCandidates].sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
  );

  for (const item of sorted) {
    if (seenUrl.has(item.sourceUrl)) continue;
    if (item.videoId && seenVideoId.has(item.videoId)) continue;
    seenUrl.add(item.sourceUrl);
    if (item.videoId) seenVideoId.add(item.videoId);
    unique.push(item);
  }

  const perBucketCap = Math.max(10, Math.ceil(targetTotal / 4));
  const buckets: Record<NewsMediaType, RawNewsCandidate[]> = {
    long_video: [],
    short_video: [],
    image: [],
    text: [],
  };

  for (const item of unique) {
    buckets[item.mediaType].push(item);
  }

  // Pick up to perBucketCap from each bucket first, preserving up to 25% AI & 15% debunk diversity,
  // then top up remaining capacity if any bucket has extras
  const selected: RawNewsCandidate[] = [];
  const extras: RawNewsCandidate[] = [];

  for (const type of ['long_video', 'short_video', 'image', 'text'] as NewsMediaType[]) {
    const list = buckets[type];
    const aiSlice = list.filter((x) => x.aiHint);
    const debunkSlice = list.filter((x) => !x.aiHint && x.debunkHint);
    const generalSlice = list.filter((x) => !x.aiHint && !x.debunkHint);

    const ordered = [
      ...aiSlice.slice(0, Math.ceil(perBucketCap * 0.25)),
      ...debunkSlice.slice(0, Math.ceil(perBucketCap * 0.15)),
      ...generalSlice,
      ...aiSlice.slice(Math.ceil(perBucketCap * 0.25)),
      ...debunkSlice.slice(Math.ceil(perBucketCap * 0.15)),
    ];

    selected.push(...ordered.slice(0, perBucketCap));
    if (ordered.length > perBucketCap) {
      extras.push(...ordered.slice(perBucketCap));
    }
  }

  if (selected.length < targetTotal && extras.length > 0) {
    selected.push(...extras.slice(0, targetTotal - selected.length));
  }

  return selected.slice(0, targetTotal);
}

export async function runThreeBaseIngestion(
  keys: PipelineKeys,
  options: { targetTotal?: number; bases?: IngestionBase[] } = {}
): Promise<{
  candidates: RawNewsCandidate[];
  counts: { youtubeApi: number; youtubeRss: number; newsApi: number };
  errors: string[];
}> {
  const errors: string[] = [];
  const enabledBases = new Set<IngestionBase>(
    options.bases && options.bases.length > 0
      ? options.bases
      : ['youtube_api', 'youtube_rss', 'newsapi']
  );

  const [ytApiRes, ytRssRes, newsApiRes] = await Promise.all([
    enabledBases.has('youtube_api') ? ingestBase1YouTubeApi(keys.youtubeApiKey, errors) : Promise.resolve([]),
    enabledBases.has('youtube_rss') ? ingestBase2YouTubeRss(keys.extraYtChannelIds, errors) : Promise.resolve([]),
    enabledBases.has('newsapi') ? ingestBase3NewsApi(keys.newsApiKeys, errors) : Promise.resolve([]),
  ]);

  const combined = [...ytApiRes, ...ytRssRes, ...newsApiRes];
  const balanced = balanceAndDeduplicateCandidates(combined, options.targetTotal ?? 400);

  return {
    candidates: balanced,
    counts: {
      youtubeApi: ytApiRes.length,
      youtubeRss: ytRssRes.length,
      newsApi: newsApiRes.length,
    },
    errors,
  };
}

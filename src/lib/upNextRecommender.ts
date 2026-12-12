import type { NewsActivityItem } from '@/hooks/useUserNewsActivity';
import type { MediaNewsArticle, MediaType } from '@/types/news-media';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'are', 'was', 'were',
  'will', 'about', 'into', 'after', 'before', 'over', 'under', 'your', 'you', 'news',
  'today', 'latest', 'breaking', 'video', 'shorts', 'watch', 'live', 'report', 'how',
  'what', 'why', 'when', 'where', 'who', 'all', 'new', 'more', 'than', 'its', 'has',
]);

export interface UserBehaviorProfile {
  likedKeys: Set<string>;
  savedKeys: Set<string>;
  watchedKeys: Set<string>;
  keywordWeights: Map<string, number>;
  sourceWeights: Map<string, number>;
  mediaTypeWeights: Map<string, number>;
  fieldWeights: Map<string, number>;
  hasSignals: boolean;
}

const DURATION_STORAGE_KEY = 'averia.news.watchDurations.v1';
const SEARCH_SIGNALS_KEY = 'averia.news.searchSignals.v1';

interface SearchSignalEntry {
  query: string;
  ts: number;
}

const FIELD_PATTERNS: Array<{ field: string; regex: RegExp }> = [
  { field: 'ai_tech', regex: /\b(ai|artificial intelligence|openai|gemini|claude|llm|chatgpt|nvidia|tech|software|startup|robot|deepfake|coding|cyber)\b|एआई|तकनीक/i },
  { field: 'india_hindi', regex: /\b(india|indian|bharat|delhi|mumbai|bengaluru|modi|bjp|congress|rbi|isro|hindi|hindustan|ndtv|aaj tak)\b|भारत|हिंदी|दिल्ली|मुंबई|मोदी/i },
  { field: 'business_finance', regex: /\b(stock|market|nifty|sensex|crypto|bitcoin|economy|gdp|inflation|finance|bank|rupee|dollar|earnings|ipo)\b|बाजार|शेयर|अर्थव्यवस्था/i },
  { field: 'politics_policy', regex: /\b(election|parliament|government|minister|policy|senate|summit|diplomacy|supreme court|law|bill)\b|चुनाव|संसद|सरकार/i },
  { field: 'defence_geo', regex: /\b(defence|defense|military|army|navy|missile|war|ukraine|russia|china|nato|border|security)\b|सेना|रक्षा/i },
  { field: 'sports_cricket', regex: /\b(cricket|ipl|bcci|kohli|rohit|football|fifa|olympics|tennis|match|tournament|goal|wicket)\b|क्रिकेट|खेल/i },
  { field: 'science_space', regex: /\b(space|isro|nasa|moon|mars|satellite|physics|climate|research|quantum|telescope|discovery)\b|अंतरिक्ष|विज्ञान/i },
  { field: 'entertainment', regex: /\b(bollywood|cinema|movie|film|music|trailer|actor|actress|series|ott|festival)\b|बॉलीवुड|फिल्म/i },
  { field: 'health_wellness', regex: /\b(health|medical|doctor|vaccine|hospital|nutrition|fitness|disease|mental health|who)\b|स्वास्थ्य/i },
];

export function inferNewsFields(text?: string | null): string[] {
  if (!text) return [];
  const fields: string[] = [];
  for (const entry of FIELD_PATTERNS) {
    if (entry.regex.test(text)) fields.push(entry.field);
  }
  return fields;
}

export function recordSearchInterestSignal(query: string) {
  const clean = query.trim();
  if (!clean || clean.length < 2) return;
  try {
    const raw = localStorage.getItem(SEARCH_SIGNALS_KEY);
    const list: SearchSignalEntry[] = raw ? JSON.parse(raw) : [];
    const next = [{ query: clean, ts: Date.now() }, ...(Array.isArray(list) ? list : []).slice(0, 39)];
    localStorage.setItem(SEARCH_SIGNALS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function getSearchSignals(): SearchSignalEntry[] {
  try {
    const raw = localStorage.getItem(SEARCH_SIGNALS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordWatchDurationSignal(articleKey: string, durationMs: number) {
  if (!articleKey || durationMs < 2000) return;
  try {
    const raw = localStorage.getItem(DURATION_STORAGE_KEY);
    const map: Record<string, number> = raw ? JSON.parse(raw) : {};
    map[articleKey] = Math.min(3_600_000, (map[articleKey] || 0) + Math.round(durationMs));
    // Keep most recent 150 keys
    const entries = Object.entries(map).slice(-150);
    localStorage.setItem(DURATION_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore
  }
}

export function getWatchDurationMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(DURATION_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function extractSignalTokens(text?: string | null): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function buildUserBehaviorProfile(params: {
  likedItems: NewsActivityItem[];
  savedItems: NewsActivityItem[];
  watchHistory: NewsActivityItem[];
}): UserBehaviorProfile {
  const likedKeys = new Set<string>();
  const savedKeys = new Set<string>();
  const watchedKeys = new Set<string>();
  const keywordWeights = new Map<string, number>();
  const sourceWeights = new Map<string, number>();
  const mediaTypeWeights = new Map<string, number>();
  const fieldWeights = new Map<string, number>();
  const durationMap = getWatchDurationMap();
  const searchSignals = getSearchSignals();

  const applyTextSignals = (text: string, baseWeight: number) => {
    const tokens = extractSignalTokens(text);
    for (const tok of tokens) {
      keywordWeights.set(tok, (keywordWeights.get(tok) || 0) + baseWeight);
    }
    const fields = inferNewsFields(text);
    for (const field of fields) {
      fieldWeights.set(field, (fieldWeights.get(field) || 0) + baseWeight * 1.3);
    }
  };

  const applyItemSignals = (item: NewsActivityItem, baseWeight: number) => {
    const src = (item.source || '').trim().toLowerCase();
    if (src) sourceWeights.set(src, (sourceWeights.get(src) || 0) + baseWeight);

    const mt = item.mediaType || item.article?.mediaType;
    if (mt) mediaTypeWeights.set(mt, (mediaTypeWeights.get(mt) || 0) + baseWeight);

    applyTextSignals(`${item.title} ${item.category || ''} ${item.description || ''}`, baseWeight);
  };

  for (const item of params.likedItems) {
    likedKeys.add(item.key);
    applyItemSignals(item, 4.0);
  }
  for (const item of params.savedItems) {
    savedKeys.add(item.key);
    applyItemSignals(item, 3.5);
  }
  for (let idx = 0; idx < params.watchHistory.length; idx++) {
    const item = params.watchHistory[idx];
    watchedKeys.add(item.key);
    const recencyFactor = Math.max(0.4, 1.5 - idx * 0.04);
    const durationSec = (durationMap[item.key] || 0) / 1000;
    const durationBoost = durationSec >= 60 ? 2.2 : durationSec >= 15 ? 1.5 : 1.0;
    applyItemSignals(item, recencyFactor * durationBoost);
  }
  for (let idx = 0; idx < searchSignals.length; idx++) {
    const s = searchSignals[idx];
    const recencyFactor = Math.max(0.6, 2.8 - idx * 0.12);
    applyTextSignals(s.query, recencyFactor);
  }

  const hasSignals =
    likedKeys.size > 0 ||
    savedKeys.size > 0 ||
    watchedKeys.size > 0 ||
    searchSignals.length > 0;

  return { likedKeys, savedKeys, watchedKeys, keywordWeights, sourceWeights, mediaTypeWeights, fieldWeights, hasSignals };
}

/**
 * Ranks `Up Next` candidates from Supabase `news_items` using content similarity to the
 * active item + persisted user behavior signals (views, watch duration, likes, saves, source/media affinity).
 */
export function rankUpNextRecommendations(params: {
  candidates: MediaNewsArticle[];
  current: MediaNewsArticle;
  preferredMediaType: MediaType;
  profile: UserBehaviorProfile;
}): MediaNewsArticle[] {
  const { candidates, current, preferredMediaType, profile } = params;
  const currentTokens = new Set(
    extractSignalTokens(`${current.title} ${current.category || ''} ${current.description || ''}`),
  );
  const currentSource = (current.source?.name || '').trim().toLowerCase();

  const scored = candidates
    .filter((item) => item.id !== current.id)
    .map((item) => {
      let score = 0;

      // 1. Media type alignment (exact subsection match + historical user media preference)
      if (item.mediaType === preferredMediaType) score += 28;
      if (item.mediaType === current.mediaType) score += 10;
      score += Math.min(12, (profile.mediaTypeWeights.get(item.mediaType) || 0) * 1.4);

      // 2. Content similarity against active item + user behavior keyword & field affinity
      const itemText = `${item.title} ${item.category || ''} ${item.description || ''}`;
      const itemTokens = extractSignalTokens(itemText);
      const itemFields = inferNewsFields(itemText);
      let overlapCount = 0;
      let profileTopicScore = 0;
      const seenItemTokens = new Set<string>();
      for (const tok of itemTokens) {
        if (seenItemTokens.has(tok)) continue;
        seenItemTokens.add(tok);
        if (currentTokens.has(tok)) overlapCount++;
        profileTopicScore += profile.keywordWeights.get(tok) || 0;
      }
      let fieldAffinity = 0;
      for (const field of itemFields) {
        fieldAffinity += profile.fieldWeights.get(field) || 0;
      }
      score += Math.min(30, overlapCount * 8);
      score += Math.min(26, profileTopicScore * 1.8);
      score += Math.min(24, fieldAffinity * 1.6);

      // 3. Channel / source affinity
      const itemSource = (item.source?.name || '').trim().toLowerCase();
      if (itemSource && itemSource === currentSource) score += 14;
      if (itemSource) score += Math.min(18, (profile.sourceWeights.get(itemSource) || 0) * 2.2);

      // 4. Category match & quality / recency score
      if (item.category && current.category && item.category === current.category) {
        score += 10;
      }
      const confidence = typeof item.confidenceScore === 'number' ? item.confidenceScore : 80;
      score += (confidence / 100) * 12;

      const ageHours = Math.max(0, (Date.now() - Date.parse(item.publishedAt || '')) / 3_600_000);
      if (!Number.isNaN(ageHours)) {
        score += Math.max(0, 12 - Math.log2(ageHours + 1) * 1.8);
      }

      // 5. Mild novelty penalty if the user already watched this exact item recently
      const key = (item.url && item.url !== '#' ? item.url : item.videoId || item.id).trim();
      if (profile.watchedKeys.has(key)) score -= 18;
      if (profile.likedKeys.has(key) || profile.savedKeys.has(key)) score -= 6;

      return { item, score };
    });

  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.item);
}

/**
 * Ranks home-feed items using the user's behavior profile (watched topics/fields,
 * search history, watch duration, likes, saves, source & format affinity) while keeping
 * fresh/Indian trending diversity intact.
 */
export function rankFeedByUserBehavior(
  articles: MediaNewsArticle[],
  profile: UserBehaviorProfile,
  seed = 1,
): MediaNewsArticle[] {
  if (articles.length <= 1) return articles;

  const scored = articles.map((item, idx) => {
    // Preserve user-uploaded items at top visibility if newly created
    let score = item._isUserContent ? 24 : 0;
    const text = `${item.title} ${item.category || ''} ${item.description || ''} ${item.source?.name || ''}`;

    if (profile.hasSignals) {
      const tokens = new Set(extractSignalTokens(text));
      let kwScore = 0;
      for (const tok of tokens) {
        kwScore += profile.keywordWeights.get(tok) || 0;
      }
      score += Math.min(32, kwScore * 1.9);

      const fields = inferNewsFields(text);
      let fieldScore = 0;
      for (const field of fields) {
        fieldScore += profile.fieldWeights.get(field) || 0;
      }
      score += Math.min(28, fieldScore * 1.7);

      const src = (item.source?.name || '').trim().toLowerCase();
      if (src) score += Math.min(18, (profile.sourceWeights.get(src) || 0) * 2.0);
      score += Math.min(12, (profile.mediaTypeWeights.get(item.mediaType) || 0) * 1.2);
    }

    // Recency + Indian/Hindi regional relevance balance
    const ageHours = Math.max(0, (Date.now() - Date.parse(item.publishedAt || '')) / 3_600_000);
    if (!Number.isNaN(ageHours)) {
      score += Math.max(0, 14 - Math.log2(ageHours + 1) * 1.9);
    }
    if (/[\u0900-\u097F]|\b(india|indian|bharat|delhi|mumbai|bengaluru|isro|sensex|nifty|rbi)\b/i.test(text)) {
      score += 8;
    }

    // Novelty penalty on recently watched items so user always sees fresh news in their field
    const key = (item.url && item.url !== '#' ? item.url : item.videoId || item.id).trim();
    if (profile.watchedKeys.has(key)) score -= 16;

    // Gentle seeded exploration jitter to avoid stale repetition across refreshes
    const jitter = (((seed * 9301 + idx * 49297) % 233280) / 233280) * 6;
    score += jitter;

    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.map((e) => e.item);
}

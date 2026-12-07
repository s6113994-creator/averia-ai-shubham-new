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
}

const DURATION_STORAGE_KEY = 'averia.news.watchDurations.v1';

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
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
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
  const durationMap = getWatchDurationMap();

  const applyItemSignals = (item: NewsActivityItem, baseWeight: number) => {
    const src = (item.source || '').trim().toLowerCase();
    if (src) sourceWeights.set(src, (sourceWeights.get(src) || 0) + baseWeight);

    const mt = item.mediaType || item.article?.mediaType;
    if (mt) mediaTypeWeights.set(mt, (mediaTypeWeights.get(mt) || 0) + baseWeight);

    const tokens = extractSignalTokens(`${item.title} ${item.category || ''} ${item.description || ''}`);
    for (const tok of tokens) {
      keywordWeights.set(tok, (keywordWeights.get(tok) || 0) + baseWeight);
    }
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

  return { likedKeys, savedKeys, watchedKeys, keywordWeights, sourceWeights, mediaTypeWeights };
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

      // 2. Content similarity against active item (topic/keyword overlap)
      const itemTokens = extractSignalTokens(`${item.title} ${item.category || ''} ${item.description || ''}`);
      let overlapCount = 0;
      let profileTopicScore = 0;
      const seenItemTokens = new Set<string>();
      for (const tok of itemTokens) {
        if (seenItemTokens.has(tok)) continue;
        seenItemTokens.add(tok);
        if (currentTokens.has(tok)) overlapCount++;
        profileTopicScore += profile.keywordWeights.get(tok) || 0;
      }
      score += Math.min(30, overlapCount * 8);
      score += Math.min(26, profileTopicScore * 1.8);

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

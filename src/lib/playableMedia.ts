import type { MediaNewsArticle } from '@/types/news-media';

const BLOCKED_VIDEOS_STORAGE_KEY = 'averia.news.blockedVideoIds';
const YOUTUBE_EMBED_ERROR_CODES = new Set([2, 5, 100, 101, 150]);

const blockedIdsMemory = new Set<string>();
let loadedFromStorage = false;
const listeners = new Set<() => void>();

function ensureLoaded() {
  if (loadedFromStorage) return;
  loadedFromStorage = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(BLOCKED_VIDEOS_STORAGE_KEY);
    if (!raw) return;
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      for (const id of arr) {
        if (typeof id === 'string' && id.trim()) blockedIdsMemory.add(id.trim());
      }
    }
  } catch {
    // ignore storage errors
  }
}

function persistBlockedIds() {
  if (typeof window === 'undefined') return;
  try {
    const arr = Array.from(blockedIdsMemory).slice(-200);
    window.localStorage.setItem(BLOCKED_VIDEOS_STORAGE_KEY, JSON.stringify(arr));
  } catch {
    // ignore storage quota errors
  }
}

export function extractYouTubeId(input?: string | null): string | undefined {
  if (!input) return undefined;
  const match = input.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/,
  );
  return match?.[1];
}

export function ytIdOf(article?: MediaNewsArticle | null): string | undefined {
  if (!article) return undefined;
  return article.videoId || extractYouTubeId(article.videoUrl) || extractYouTubeId(article.url);
}

export function isPlayableHtml5VideoUrl(url?: string | null): boolean {
  if (!url) return false;
  if (/(?:youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(url)) return false;
  return (
    /\.(mp4|webm|mov|m4v|ogg|m3u8)(?:$|[?#])/i.test(url) ||
    /\/storage\/v1\/object\//i.test(url)
  );
}

export function isVideoIdBlocked(videoId?: string | null): boolean {
  if (!videoId) return false;
  ensureLoaded();
  return blockedIdsMemory.has(videoId);
}

export function isArticlePlayable(article?: MediaNewsArticle | null): boolean {
  if (!article) return false;
  const vid = ytIdOf(article);
  if (vid && isVideoIdBlocked(vid)) return false;
  return true;
}

export function markVideoIdBlocked(videoId?: string | null): void {
  if (!videoId) return;
  ensureLoaded();
  if (blockedIdsMemory.has(videoId)) return;
  blockedIdsMemory.add(videoId);
  persistBlockedIds();
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('averia:blocked-video-added', { detail: { videoId } }));
  }
}

export function subscribeBlockedVideos(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

/**
 * Inspects YouTube iframe postMessage payloads for embed-disabled / unavailable error events
 * (`onError` codes 101, 150, 100, 5, 2) and returns the error code when unplayable.
 */
export function parseYouTubePostMessageError(rawData: unknown): { videoId?: string; errorCode: number } | null {
  if (!rawData) return null;
  let parsed: any = rawData;
  if (typeof rawData === 'string') {
    if (!rawData.startsWith('{')) return null;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object') return null;

  if (parsed.event === 'onError') {
    const code = Number(parsed.info);
    if (YOUTUBE_EMBED_ERROR_CODES.has(code)) {
      const vid = extractYouTubeId(parsed?.videoData?.video_id ? `https://youtu.be/${parsed.videoData.video_id}` : '');
      return { videoId: vid, errorCode: code };
    }
  }

  if (parsed.event === 'infoDelivery' && parsed.info && typeof parsed.info === 'object') {
    const code = Number(parsed.info.errorCode ?? parsed.info.videoError);
    if (YOUTUBE_EMBED_ERROR_CODES.has(code)) {
      const rawVid = typeof parsed.info?.videoData?.video_id === 'string' ? parsed.info.videoData.video_id : undefined;
      return { videoId: rawVid, errorCode: code };
    }
  }

  return null;
}

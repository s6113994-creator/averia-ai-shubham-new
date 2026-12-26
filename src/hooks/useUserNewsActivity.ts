import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { isTableUnavailableForSession, markTableUnavailableIf404 } from '@/lib/supabaseTableGuard';
import { useAuth } from '@/hooks/useAuth';
import { useScope } from '@/lib/scope';
import { toast } from 'sonner';
import { classifyMediaType, type MediaNewsArticle, type MediaType } from '@/types/news-media';

export interface NewsActivityItem {
  id: string;
  key: string;
  url: string;
  title: string;
  description: string;
  imageUrl: string | null;
  source: string;
  category?: string;
  newsCategory?: 'real' | 'debunked' | 'ai';
  mediaType?: MediaType;
  publishedAt?: string;
  confidenceScore?: number;
  isDebunked?: boolean;
  videoId?: string;
  article: MediaNewsArticle;
  timestamp: string;
}

const ACTIVITY_EVENT = 'averia:news-activity-changed';
const MAX_HISTORY_ITEMS = 100;

export function getArticleActivityKey(article: Pick<MediaNewsArticle, 'id' | 'url' | 'videoId' | 'title'>): string {
  if (article.url && article.url !== '#') return article.url.trim();
  if (article.videoId) return `yt:${article.videoId}`;
  return article.id || article.title;
}

function buildSnapshot(article: MediaNewsArticle, overrideId?: string, timestamp?: string): NewsActivityItem {
  const key = getArticleActivityKey(article);
  return {
    id: overrideId || article.id || key,
    key,
    url: article.url || '#',
    title: article.title,
    description: article.description || '',
    imageUrl: article.urlToImage || null,
    source: article.source?.name || 'Unknown',
    category: article.category,
    newsCategory: article.newsCategory,
    mediaType: article.mediaType,
    publishedAt: article.publishedAt,
    confidenceScore: article.confidenceScore,
    isDebunked: article.isDebunked,
    videoId: article.videoId,
    article,
    timestamp: timestamp || new Date().toISOString(),
  };
}

function readLocalList(storageKey: string): NewsActivityItem[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalList(storageKey: string, items: NewsActivityItem[]) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS)));
  } catch {
    // ignore storage quota errors
  }
}

function rowToActivityItem(row: any, kind: 'saved' | 'liked' | 'history'): NewsActivityItem {
  const metaArticle = row?.metadata?.article as MediaNewsArticle | undefined;
  if (metaArticle && metaArticle.title) {
    return buildSnapshot(metaArticle, row.id, row.created_at);
  }
  const url = row.url || row.media_url || '#';
  const title = row.title || 'Untitled News';
  const description = row.description || row.content || '';
  const sourceName = row.source || row?.metadata?.source || 'Averia News';
  const imageUrl = row.image_url || row?.metadata?.imageUrl || null;
  const mediaType =
    (row?.metadata?.mediaType as MediaType) ||
    classifyMediaType({ title, description, url, urlToImage: imageUrl });

  const article: MediaNewsArticle = {
    id: row.id || url || title,
    title,
    description,
    url,
    urlToImage: imageUrl,
    publishedAt: row.published_at || row?.metadata?.publishedAt || row.created_at || new Date().toISOString(),
    source: { id: null, name: sourceName },
    author: row?.metadata?.author || null,
    content: description,
    category: row.category || row?.metadata?.category,
    newsCategory: row?.metadata?.newsCategory,
    mediaType,
    videoId: row?.metadata?.videoId,
    confidenceScore: row?.metadata?.confidenceScore,
    isDebunked: Boolean(row?.metadata?.isDebunked),
  };

  return {
    id: row.id || getArticleActivityKey(article),
    key: getArticleActivityKey(article),
    url,
    title,
    description,
    imageUrl,
    source: sourceName,
    category: article.category,
    newsCategory: article.newsCategory,
    mediaType,
    publishedAt: article.publishedAt,
    confidenceScore: article.confidenceScore,
    isDebunked: article.isDebunked,
    videoId: article.videoId,
    article,
    timestamp: row.created_at || new Date().toISOString(),
  };
}

export function useUserNewsActivity() {
  const { user } = useAuth();
  const scope = useScope();
  const scopeSuffix = `${user?.id || 'guest'}:${scope.isJoint ? `joint:${scope.workspaceId}` : 'personal'}`;
  const envTag = scope.isJoint && scope.workspaceId ? `joint:${scope.workspaceId}` : 'personal';

  const keys = useMemo(
    () => ({
      liked: `averia.news.liked.${scopeSuffix}`,
      saved: `averia.news.saved.${scopeSuffix}`,
      history: `averia.news.history.${scopeSuffix}`,
    }),
    [scopeSuffix],
  );

  const [likedItems, setLikedItems] = useState<NewsActivityItem[]>(() => readLocalList(keys.liked));
  const [savedItems, setSavedItems] = useState<NewsActivityItem[]>(() => readLocalList(keys.saved));
  const [watchHistory, setWatchHistory] = useState<NewsActivityItem[]>(() => readLocalList(keys.history));
  const [loading, setLoading] = useState(false);
  const lastWatchRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });

  const syncFromStorageAndDb = useCallback(async () => {
    setLikedItems(readLocalList(keys.liked));
    setSavedItems(readLocalList(keys.saved));
    setWatchHistory(readLocalList(keys.history));

    if (!user?.id) return;
    setLoading(true);
    try {
      const [savedRes, vaultRes] = await Promise.all([
        supabase
          .from('saved_news')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(100),
        isTableUnavailableForSession('vault_items')
          ? Promise.resolve({ data: null, error: null })
          : supabase
              .from('vault_items')
              .select('id, kind, title, content, media_url, metadata, created_at')
              .eq('user_id', user.id)
              .eq('vault_type', 'agentic')
              .in('kind', ['liked_news', 'watch_history'])
              .order('created_at', { ascending: false })
              .limit(200),
      ]);

      if (vaultRes.error) {
        markTableUnavailableIf404('vault_items', vaultRes.error);
      }

      if (savedRes.data) {
        const localSaved = new Map(readLocalList(keys.saved).map((i) => [i.key, i]));
        const mappedSaved = savedRes.data.map((row: any) => {
          const base = rowToActivityItem(row, 'saved');
          const cached = localSaved.get(base.key);
          if (cached?.article) {
            return {
              ...base,
              mediaType: cached.article.mediaType,
              videoId: cached.article.videoId,
              newsCategory: cached.article.newsCategory,
              confidenceScore: cached.article.confidenceScore,
              isDebunked: cached.article.isDebunked,
              article: { ...cached.article, id: row.id || cached.article.id },
            };
          }
          return base;
        });
        writeLocalList(keys.saved, mappedSaved);
        setSavedItems(mappedSaved);
      }

      if (vaultRes.data) {
        const likedRows = vaultRes.data
          .filter((r: any) => r.kind === 'liked_news')
          .map((r: any) => rowToActivityItem(r, 'liked'));
        const historyRows = vaultRes.data
          .filter((r: any) => r.kind === 'watch_history')
          .map((r: any) => rowToActivityItem(r, 'history'));

        writeLocalList(keys.liked, likedRows);
        writeLocalList(keys.history, historyRows);
        setLikedItems(likedRows);
        setWatchHistory(historyRows);
      }
    } catch {
      // keep local state if offline
    } finally {
      setLoading(false);
    }
  }, [keys, user?.id]);

  useEffect(() => {
    syncFromStorageAndDb();
  }, [syncFromStorageAndDb]);

  useEffect(() => {
    const onExternalUpdate = () => {
      setLikedItems(readLocalList(keys.liked));
      setSavedItems(readLocalList(keys.saved));
      setWatchHistory(readLocalList(keys.history));
    };
    window.addEventListener(ACTIVITY_EVENT, onExternalUpdate);
    return () => window.removeEventListener(ACTIVITY_EVENT, onExternalUpdate);
  }, [keys]);

  const emitChange = () => {
    window.dispatchEvent(new CustomEvent(ACTIVITY_EVENT));
  };

  const likedKeySet = useMemo(() => new Set(likedItems.map((i) => i.key)), [likedItems]);
  const savedKeySet = useMemo(() => new Set(savedItems.map((i) => i.key)), [savedItems]);

  const isLiked = useCallback(
    (article?: MediaNewsArticle | null) => (article ? likedKeySet.has(getArticleActivityKey(article)) : false),
    [likedKeySet],
  );

  const isSaved = useCallback(
    (article?: MediaNewsArticle | null) => (article ? savedKeySet.has(getArticleActivityKey(article)) : false),
    [savedKeySet],
  );

  const toggleLike = useCallback(
    async (article: MediaNewsArticle) => {
      const key = getArticleActivityKey(article);
      const currentlyLiked = likedKeySet.has(key);
      const snapshot = buildSnapshot(article);

      const nextList = currentlyLiked
        ? likedItems.filter((i) => i.key !== key)
        : [snapshot, ...likedItems.filter((i) => i.key !== key)];
      writeLocalList(keys.liked, nextList);
      setLikedItems(nextList);
      emitChange();

      toast.success(currentlyLiked ? 'Removed from Liked News' : 'Added to Liked News');

      if (!user?.id) return;
      try {
        if (currentlyLiked) {
          await supabase
            .from('vault_items')
            .delete()
            .eq('user_id', user.id)
            .eq('vault_type', 'agentic')
            .eq('kind', 'liked_news')
            .eq('media_url', key);
        } else {
          await supabase.from('vault_items').insert({
            user_id: user.id,
            vault_type: 'agentic',
            kind: 'liked_news',
            title: article.title,
            content: article.description || '',
            media_url: key,
            environment_context: envTag,
            metadata: { article } as any,
          });
        }
      } catch {
        // optimistic local state stays intact
      }
    },
    [likedKeySet, likedItems, keys.liked, user?.id, envTag],
  );

  const toggleSave = useCallback(
    async (article: MediaNewsArticle) => {
      const key = getArticleActivityKey(article);
      const currentlySaved = savedKeySet.has(key);
      const snapshot = buildSnapshot(article);

      const nextList = currentlySaved
        ? savedItems.filter((i) => i.key !== key)
        : [snapshot, ...savedItems.filter((i) => i.key !== key)];
      writeLocalList(keys.saved, nextList);
      setSavedItems(nextList);
      emitChange();

      toast.success(currentlySaved ? 'Removed from Saved News' : 'Saved to Saved News');

      if (!user?.id) return;
      try {
        if (currentlySaved) {
          await supabase
            .from('saved_news')
            .delete()
            .eq('user_id', user.id)
            .eq('url', article.url || key);
        } else {
          await supabase.from('saved_news').insert({
            user_id: user.id,
            title: article.title,
            description: article.description || '',
            url: article.url || key,
            image_url: article.urlToImage || null,
            source: article.source?.name || 'Averia News',
            published_at: article.publishedAt || new Date().toISOString(),
            category: article.category || article.newsCategory || 'general',
            environment_context: envTag,
          });
        }
      } catch {
        // optimistic local state stays intact
      }
    },
    [savedKeySet, savedItems, keys.saved, user?.id, envTag],
  );

  const recordWatch = useCallback(
    async (article: MediaNewsArticle) => {
      if (!article?.title) return;
      const key = getArticleActivityKey(article);
      const now = Date.now();
      if (lastWatchRef.current.key === key && now - lastWatchRef.current.at < 4000) {
        return;
      }
      lastWatchRef.current = { key, at: now };

      const snapshot = buildSnapshot(article);
      const currentList = readLocalList(keys.history);
      const nextList = [snapshot, ...currentList.filter((i) => i.key !== key)].slice(0, MAX_HISTORY_ITEMS);
      writeLocalList(keys.history, nextList);
      setWatchHistory(nextList);
      emitChange();

      if (!user?.id) return;
      try {
        await supabase
          .from('vault_items')
          .delete()
          .eq('user_id', user.id)
          .eq('vault_type', 'agentic')
          .eq('kind', 'watch_history')
          .eq('media_url', key);

        await supabase.from('vault_items').insert({
          user_id: user.id,
          vault_type: 'agentic',
          kind: 'watch_history',
          title: article.title,
          content: article.description || '',
          media_url: key,
          environment_context: envTag,
          metadata: { article } as any,
        });
      } catch {
        // silent fallback
      }
    },
    [keys.history, user?.id, envTag],
  );

  const removeLiked = useCallback(
    async (item: NewsActivityItem) => {
      const next = likedItems.filter((i) => i.key !== item.key && i.id !== item.id);
      writeLocalList(keys.liked, next);
      setLikedItems(next);
      emitChange();
      if (!user?.id) return;
      await supabase
        .from('vault_items')
        .delete()
        .eq('user_id', user.id)
        .eq('vault_type', 'agentic')
        .eq('kind', 'liked_news')
        .eq('media_url', item.key);
    },
    [likedItems, keys.liked, user?.id],
  );

  const removeSaved = useCallback(
    async (item: NewsActivityItem) => {
      const next = savedItems.filter((i) => i.key !== item.key && i.id !== item.id);
      writeLocalList(keys.saved, next);
      setSavedItems(next);
      emitChange();
      if (!user?.id) return;
      await supabase
        .from('saved_news')
        .delete()
        .eq('user_id', user.id)
        .eq('url', item.url);
    },
    [savedItems, keys.saved, user?.id],
  );

  const removeWatchItem = useCallback(
    async (item: NewsActivityItem) => {
      const next = watchHistory.filter((i) => i.key !== item.key && i.id !== item.id);
      writeLocalList(keys.history, next);
      setWatchHistory(next);
      emitChange();
      if (!user?.id) return;
      await supabase
        .from('vault_items')
        .delete()
        .eq('user_id', user.id)
        .eq('vault_type', 'agentic')
        .eq('kind', 'watch_history')
        .eq('media_url', item.key);
    },
    [watchHistory, keys.history, user?.id],
  );

  const clearWatchHistory = useCallback(async () => {
    writeLocalList(keys.history, []);
    setWatchHistory([]);
    emitChange();
    toast.success('Watch history cleared');
    if (!user?.id) return;
    await supabase
      .from('vault_items')
      .delete()
      .eq('user_id', user.id)
      .eq('vault_type', 'agentic')
      .eq('kind', 'watch_history');
  }, [keys.history, user?.id]);

  return {
    likedItems,
    savedItems,
    watchHistory,
    loading,
    isLiked,
    isSaved,
    toggleLike,
    toggleSave,
    recordWatch,
    removeLiked,
    removeSaved,
    removeWatchItem,
    clearWatchHistory,
    refresh: syncFromStorageAndDb,
  };
}

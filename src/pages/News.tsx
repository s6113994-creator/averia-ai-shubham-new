import { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { Search, RefreshCw, Plus, X, ChevronDown, Check, History } from 'lucide-react';
import { NewsAveriaChatDock } from '@/components/news/NewsAveriaChatDock';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Layout } from '@/components/layout/Layout';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { NewsCategory } from '@/types';
import { NewsSectionGrid, type NewsTopTab } from '@/components/news/NewsSectionGrid';
import { classifyMediaType, type MediaNewsArticle, type MediaType, type NewsFeedCategory } from '@/types/news-media';
import { dualSyncHeadlinesToYouTube, fetchTrendingVideos, registerSeen, areAllKeysExhausted, getHistoricalFeed, getHistoricalNewsFeed } from '@/lib/youtube-client';
import {
  FEED_PAGE_SIZE,
  SEARCH_BATCH_SIZE,
  createFeedSeed,
  fetchNewsItemsPage,
  fetchUserUploadedNews,
  isCleanHighSignalArticle,
  isStrictAiArticle,
  mapNewsItemRow,
  searchNewsItemsSupabaseFirst,
  seededShuffle,
} from '@/lib/newsFeedClient';
import { isArticlePlayable, subscribeBlockedVideos } from '@/lib/playableMedia';
import { stripHtml } from '@/lib/text';

const categories: { value: NewsCategory | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'general', label: 'General' },
  { value: 'technology', label: 'Technology' },
  { value: 'sports', label: 'Sports' },
  { value: 'business', label: 'Business' },
  { value: 'entertainment', label: 'Entertainment' },
  { value: 'health', label: 'Health' },
  { value: 'science', label: 'Science' },
];

const LOCALSTORAGE_KEY = 'averia_news_cache';
const LOCALSTORAGE_TTL = 10 * 60 * 1000; // 10 minutes
const SEARCH_HISTORY_KEY = 'averia.news.searchHistory';
const MAX_SEARCH_HISTORY = 10;

function loadSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, MAX_SEARCH_HISTORY) : [];
  } catch {
    return [];
  }
}

function saveSearchHistory(list: string[]) {
  try {
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list.slice(0, MAX_SEARCH_HISTORY)));
  } catch {
    // ignore storage errors
  }
}

function normalizeDisplayArticle(article: MediaNewsArticle): MediaNewsArticle {
  return {
    ...article,
    title: stripHtml(article.title),
    description: article.description ? stripHtml(article.description) : null,
    content: article.content ? stripHtml(article.content) : null,
    source: { ...article.source, name: stripHtml(article.source?.name || 'Averia News') },
  };
}

function loadFromLocalStorage(): MediaNewsArticle[] | null {
  try {
    const raw = localStorage.getItem(LOCALSTORAGE_KEY);
    if (!raw) return null;
    const { articles, timestamp } = JSON.parse(raw);
    if (Date.now() - timestamp > LOCALSTORAGE_TTL) return null;
    return articles?.slice(0, 10) || null;
  } catch { return null; }
}

function saveToLocalStorage(articles: MediaNewsArticle[]) {
  try {
    localStorage.setItem(LOCALSTORAGE_KEY, JSON.stringify({
      articles: articles.slice(0, 10),
      timestamp: Date.now(),
    }));
  } catch { /* quota exceeded */ }
}

/** Strict dedup: videoId for videos, url for articles. If in both API+DB, keep API (green dot). */
function strictMergeDedup(existing: MediaNewsArticle[], incoming: MediaNewsArticle[]): MediaNewsArticle[] {
  const keyMap = new Map<string, MediaNewsArticle>();
  // Add existing first
  for (const a of existing) {
    const key = a.videoId || a.url || a.title;
    if (key) keyMap.set(key, a);
  }
  // Incoming overwrites if it's 'live' (green dot priority)
  for (const a of incoming) {
    const key = a.videoId || a.url || a.title;
    if (!key) continue;
    const prev = keyMap.get(key);
    if (!prev || a._source === 'live') {
      keyMap.set(key, a);
    }
  }
  return Array.from(keyMap.values());
}

export default function News() {
  const { user } = useAuth();
  const location = useLocation();
  const [realNews, setRealNews] = useState<MediaNewsArticle[]>(() => (loadFromLocalStorage() || []).filter(isCleanHighSignalArticle));
  const [aiNews, setAiNews] = useState<MediaNewsArticle[]>([]);
  const [activeArticleContext, setActiveArticleContext] = useState<MediaNewsArticle | null>(null);
  const [externalOpenArticle, setExternalOpenArticle] = useState<MediaNewsArticle | null>(
    () => ((location.state as any)?.openArticle as MediaNewsArticle | undefined) || null,
  );
  const [activeView, setActiveView] = useState<NewsTopTab>('non_ai');
  const [activeMediaTab, setActiveMediaTab] = useState<string>('long_video');
  const [feedSeed, setFeedSeed] = useState<number>(() => createFeedSeed());
  const [initialFeedLoaded, setInitialFeedLoaded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [unifiedSearchItems, setUnifiedSearchItems] = useState<MediaNewsArticle[]>([]);
  const lastSyncedSearchRef = useRef<string>('');
  const searchRequestIdRef = useRef<number>(0);
  const searchAbortRef = useRef<AbortController | null>(null);
  const [searchHistory, setSearchHistory] = useState<string[]>(() => loadSearchHistory());
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [liveSearching, setLiveSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [selectedCategory, setSelectedCategory] = useState<NewsCategory | 'all'>('all');
  const [loading, setLoading] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [loadingMoreNews, setLoadingMoreNews] = useState(false);
  const [loadingMoreLong, setLoadingMoreLong] = useState(false);
  const [loadingMoreShort, setLoadingMoreShort] = useState(false);

  // Supabase news_items offsets & hasMore per (category:mediaType)
  const supabaseOffsetsRef = useRef<Record<string, number>>({});
  const [supabaseHasMore, setSupabaseHasMore] = useState<Record<string, boolean>>({});
  const [usingSupabaseNewsItems, setUsingSupabaseNewsItems] = useState(false);

  const handleUserNewsCreated = useCallback((article: MediaNewsArticle) => {
    if (article.newsCategory === 'ai') {
      setAiNews((prev) => strictMergeDedup([article], prev));
      setActiveView('ai');
    } else {
      setRealNews((prev) => strictMergeDedup([article], prev));
      setActiveView('non_ai');
    }
    setActiveMediaTab(article.mediaType);
  }, []);

  // Legacy Pagination state (fallback if news_items is empty before initial cron sync)
  const [newsPage, setNewsPage] = useState(1);
  const [hasMoreNews, setHasMoreNews] = useState(true);
  const [ytPageTokens, setYtPageTokens] = useState<{ long: string | null; short: string | null }>({ long: null, short: null });
  const [hasMoreVideos, setHasMoreVideos] = useState<{ long: boolean; short: boolean }>({ long: true, short: true });
  // Archive offset for hybrid feed
  const [archiveOffset, setArchiveOffset] = useState<{ long: number; short: number; news: number }>({ long: 0, short: 0, news: 0 });

  useEffect(() => {
    const incoming = (location.state as any)?.openArticle as MediaNewsArticle | undefined;
    if (incoming) {
      setExternalOpenArticle(incoming);
    }
  }, [location.state]);

  useEffect(() => {
    const unsub = subscribeBlockedVideos(() => {
      setRealNews((prev) => prev.filter(isArticlePlayable));
      setAiNews((prev) => prev.filter(isArticlePlayable));
      setUnifiedSearchItems((prev) => prev.filter(isArticlePlayable));
    });
    return unsub;
  }, []);

  const recordSearchHistory = useCallback((rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q) return;
    setSearchHistory((prev) => {
      const next = [q, ...prev.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(0, MAX_SEARCH_HISTORY);
      saveSearchHistory(next);
      return next;
    });
  }, []);

  const removeSearchHistoryItem = useCallback((item: string) => {
    setSearchHistory((prev) => {
      const next = prev.filter((x) => x.toLowerCase() !== item.toLowerCase());
      saveSearchHistory(next);
      return next;
    });
  }, []);

  const openFreshSearchModal = useCallback(() => {
    setSearchQuery('');
    setSearchFocused(true);
    setSearchOpen(true);
  }, []);

  useEffect(() => {
    const onOpenSearchEvent = () => openFreshSearchModal();
    window.addEventListener('averia:open-news-search', onOpenSearchEvent);
    return () => window.removeEventListener('averia:open-news-search', onOpenSearchEvent);
  }, [openFreshSearchModal]);

  const submitSearchQuery = useCallback((rawQuery: string) => {
    const q = rawQuery.trim();
    if (q) {
      recordSearchHistory(q);
      setUnifiedSearchItems([]);
      setActiveMediaTab('all');
    }
    lastSyncedSearchRef.current = '';
    setSearchQuery(q);
    setDebouncedSearchQuery(q);
    setSearchOpen(false);
  }, [recordSearchHistory]);

  useEffect(() => {
    if (!searchOpen) {
      setSearchFocused(false);
      return;
    }
    setSearchFocused(true);
    const frame = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [searchOpen]);

  const buildNewsCacheKey = useCallback((page: number, pageSize: number) => {
    const categoryKey = selectedCategory === 'all' ? 'general' : selectedCategory;
    return `news:${categoryKey}:${page}:${pageSize}:${searchQuery || ''}`;
  }, [selectedCategory, searchQuery]);

  const archiveNewsToCache = useCallback(async (key: string, articles: MediaNewsArticle[]) => {
    if (!articles.length) return;
    try {
      // Refresh session if needed before DB write
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.expires_at && session.expires_at - Math.floor(Date.now() / 1000) < 60) {
        await supabase.auth.refreshSession();
      }
      await supabase.from('api_cache').upsert({
        cache_key: key,
        data: { articles } as any,
        source: 'newsapi',
        expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      }, { onConflict: 'cache_key' });
    } catch (e) {
      console.warn('[Archive] News cache write error:', e);
    }
  }, []);

  const searchApiCacheFirst = useCallback(async (query: string): Promise<MediaNewsArticle[]> => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return [];

    const word = normalized.split(/\s+/).find(w => w.length > 2) || normalized;
    const categoryKey = selectedCategory === 'all' ? '' : selectedCategory;

    try {
      // Ensure valid session before search queries
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.expires_at && session.expires_at - Math.floor(Date.now() / 1000) < 60) {
        await supabase.auth.refreshSession();
      }
      const [newsResult, longResult, shortResult] = await Promise.all([
        supabase
          .from('api_cache')
          .select('data, created_at')
          .like('cache_key', categoryKey ? `news:${categoryKey}:%${word}%` : `news:%${word}%`)
          .order('created_at', { ascending: false })
          .limit(30),
        supabase
          .from('api_cache')
          .select('data, created_at')
          .like('cache_key', `yt:long:%${word}%`)
          .order('created_at', { ascending: false })
          .limit(20),
        supabase
          .from('api_cache')
          .select('data, created_at')
          .like('cache_key', `yt:short:%${word}%`)
          .order('created_at', { ascending: false })
          .limit(20),
      ]);

      const rows = [
        ...(newsResult.data || []),
        ...(longResult.data || []),
        ...(shortResult.data || []),
      ];

      const collected: MediaNewsArticle[] = [];
      for (const row of rows) {
        const payload = row.data as any;
        const payloadArticles = Array.isArray(payload?.articles) ? payload.articles : [];

        for (const article of payloadArticles) {
          if (!article?.title || !article?.url || article.title === '[Removed]') continue;

          const haystack = `${article.title} ${article.description || ''}`.toLowerCase();
          if (!haystack.includes(word)) continue;

          collected.push({
            ...article,
            mediaType: article.mediaType || classifyMediaType(article),
            isDebunked: false,
          });
        }
      }

      const seen = new Set<string>();
      const deduped = collected.filter((article) => {
        const key = article.videoId || article.url || article.title;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      deduped.sort((a, b) => Date.parse(b.publishedAt || '') - Date.parse(a.publishedAt || ''));
      return deduped;
    } catch (error) {
      console.warn('[Cache Search] failed:', error);
      return [];
    }
  }, [selectedCategory]);

  const mapViewToCategory = (view: NewsTopTab): NewsFeedCategory =>
    view === 'ai' ? 'ai' : 'non_ai';

  const applySupabasePage = useCallback(
    (category: NewsFeedCategory, articles: MediaNewsArticle[], replace: boolean) => {
      const cleanArticles = articles
        .map(normalizeDisplayArticle)
        .filter(isCleanHighSignalArticle)
        .filter(isArticlePlayable);
      if (category === 'ai') {
        const strictAi = cleanArticles.filter(isStrictAiArticle);
        setAiNews((prev) => (replace ? strictAi : strictMergeDedup(prev, strictAi)));
      } else {
        const nonAi = cleanArticles.filter((a) => !a.isDebunked && a.newsCategory !== 'ai');
        setRealNews((prev) => (replace ? nonAi : strictMergeDedup(prev, nonAi)));
      }
    },
    []
  );

  const loadSupabaseSectionPage = useCallback(
    async (view: NewsTopTab, mediaType: MediaType | 'all', resetOffset = false, activeSeed = feedSeed) => {
      const category = mapViewToCategory(view);
      const key = `${category}:${mediaType}`;
      const offset = resetOffset ? 0 : (supabaseOffsetsRef.current[key] || 0);
      const page = await fetchNewsItemsPage({
        category,
        mediaType,
        offset,
        limit: FEED_PAGE_SIZE,
        topic: selectedCategory === 'all' ? undefined : selectedCategory,
        seed: activeSeed,
      });

      if (page.articles.length > 0) {
        supabaseOffsetsRef.current[key] = offset + page.totalFetched;
        setSupabaseHasMore((prev) => ({ ...prev, [key]: page.hasMore }));
        applySupabasePage(category, page.articles, resetOffset && offset === 0);
        setUsingSupabaseNewsItems(true);
      } else if (resetOffset) {
        setSupabaseHasMore((prev) => ({ ...prev, [key]: false }));
      }
      return page;
    },
    [feedSeed, selectedCategory, applySupabasePage]
  );

  const runLiveSearch = useCallback(async (queryText: string, forceSync = false) => {
    const q = queryText.trim();
    if (!q) return;
    const reqId = ++searchRequestIdRef.current;
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    // Clear stale cards from any previous query before starting targeted search
    setUnifiedSearchItems([]);
    setLiveSearching(true);
    try {
      // STEP 5.1: Query Supabase first with strict relevance across title, description, tags, and content
      const initialDbMatches = (await searchNewsItemsSupabaseFirst({
        query: q,
        topic: selectedCategory === 'all' ? undefined : selectedCategory,
        limit: SEARCH_BATCH_SIZE,
      }))
        .map(normalizeDisplayArticle)
        .filter(isCleanHighSignalArticle)
        .filter(isArticlePlayable);

      if (reqId !== searchRequestIdRef.current) return;
      if (initialDbMatches.length > 0) {
        setUnifiedSearchItems(initialDbMatches);
        setRealNews(initialDbMatches.filter((a) => !a.isDebunked && a.newsCategory !== 'ai'));
        setAiNews(initialDbMatches.filter(isStrictAiArticle));
      }

      // STEP 5.2–5.4: When Supabase lacks sufficient targeted matches (<12), call Base 3 -> Genesis (10 subagents, 10 rules) -> Supabase lifetime upsert
      const normalizedKey = q.toLowerCase();
      let syncedFallbackItems: MediaNewsArticle[] = [];
      if (initialDbMatches.length < 12 || forceSync || lastSyncedSearchRef.current !== normalizedKey) {
        lastSyncedSearchRef.current = normalizedKey;
        try {
          const syncResp = await fetch('/api/news/search-sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({ query: q, maxItems: SEARCH_BATCH_SIZE }),
          });
          if (syncResp.ok) {
            const syncPayload = await syncResp.json().catch(() => null);
            if (Array.isArray(syncPayload?.items)) {
              syncedFallbackItems = syncPayload.items
                .map(mapNewsItemRow)
                .map(normalizeDisplayArticle)
                .filter(isCleanHighSignalArticle)
                .filter(isArticlePlayable);
            }
          }
        } catch {
          // Continue with Supabase/edge fallback cleanly
        }
      }

      if (reqId !== searchRequestIdRef.current) return;

      // Re-query refreshed Supabase lifetime store for a clean 25-item batch
      const dbMatches = await searchNewsItemsSupabaseFirst({
        query: q,
        topic: selectedCategory === 'all' ? undefined : selectedCategory,
        limit: SEARCH_BATCH_SIZE,
      });

      if (reqId !== searchRequestIdRef.current) return;
      let finalMatches = dbMatches.length > 0 ? dbMatches : syncedFallbackItems;

      if (finalMatches.length === 0) {
        const [newsRes, ytLongRes, ytShortRes] = await Promise.allSettled([
          supabase.functions.invoke('fetch-news', {
            body: {
              category: selectedCategory === 'all' ? 'general' : selectedCategory,
              pageSize: SEARCH_BATCH_SIZE,
              page: 1,
              query: q,
              bypassCache: true,
            },
          }),
          fetchTrendingVideos('long', 8, null, `${q} news`),
          fetchTrendingVideos('short', 6, null, `${q} shorts`),
        ]);
        const fallbackItems: MediaNewsArticle[] = [];
        const nowISO = new Date().toISOString();
        const newsData = newsRes.status === 'fulfilled' ? newsRes.value.data : null;
        if (newsData?.success && Array.isArray(newsData.articles)) {
          for (const a of newsData.articles) {
            fallbackItems.push({
              ...a,
              mediaType: a.mediaType || classifyMediaType(a),
              isDebunked: false,
              _source: 'live',
              _fetchedAt: nowISO,
            });
          }
        }
        if (ytLongRes.status === 'fulfilled') fallbackItems.push(...ytLongRes.value.articles);
        if (ytShortRes.status === 'fulfilled') fallbackItems.push(...ytShortRes.value.articles);
        finalMatches = fallbackItems;
      }

      if (reqId !== searchRequestIdRef.current) return;
      const cleanMatches = finalMatches
        .map(normalizeDisplayArticle)
        .filter(isCleanHighSignalArticle)
        .filter(isArticlePlayable)
        .slice(0, SEARCH_BATCH_SIZE);
      setUnifiedSearchItems(cleanMatches);
      setRealNews(cleanMatches.filter((a) => !a.isDebunked && a.newsCategory !== 'ai'));
      setAiNews(cleanMatches.filter(isStrictAiArticle));
    } catch (err: any) {
      if (err?.name !== 'AbortError' && reqId === searchRequestIdRef.current) {
        toast.error('Search failed. Showing available results.');
      }
    } finally {
      if (reqId === searchRequestIdRef.current) {
        setLiveSearching(false);
      }
    }
  }, [selectedCategory]);

  const fetchNews = useCallback(async (forceNewSeed = false) => {
    const activeSeed = forceNewSeed ? createFeedSeed() : feedSeed;
    if (forceNewSeed) setFeedSeed(activeSeed);

    setLoading(true);
    setNewsPage(1);
    setHasMoreNews(true);
    setYtPageTokens({ long: null, short: null });
    setHasMoreVideos({ long: true, short: true });
    supabaseOffsetsRef.current = {};

    try {
      const searchText = debouncedSearchQuery.trim();

      // Unified Search: Live Search -> 10-Rule Verification -> Supabase `news_items` -> Unified Feed
      if (searchText) {
        await runLiveSearch(searchText, forceNewSeed);
        setInitialFeedLoaded(true);
        setLoading(false);
        return;
      }

      setUnifiedSearchItems([]);

      // 1. Instant Supabase `news_items` + `user_data` permanent storage load across buckets (30 items/bucket)
      const [
        verifiedLong,
        verifiedShort,
        verifiedImage,
        verifiedText,
        aiAll,
        userUploaded,
      ] = await Promise.all([
        fetchNewsItemsPage({ category: 'non_ai', mediaType: 'long_video', offset: 0, limit: FEED_PAGE_SIZE, topic: selectedCategory === 'all' ? undefined : selectedCategory, seed: activeSeed }),
        fetchNewsItemsPage({ category: 'non_ai', mediaType: 'short_video', offset: 0, limit: FEED_PAGE_SIZE, topic: selectedCategory === 'all' ? undefined : selectedCategory, seed: activeSeed + 7 }),
        fetchNewsItemsPage({ category: 'non_ai', mediaType: 'image', offset: 0, limit: FEED_PAGE_SIZE, topic: selectedCategory === 'all' ? undefined : selectedCategory, seed: activeSeed + 13 }),
        fetchNewsItemsPage({ category: 'non_ai', mediaType: 'text', offset: 0, limit: FEED_PAGE_SIZE, topic: selectedCategory === 'all' ? undefined : selectedCategory, seed: activeSeed + 19 }),
        fetchNewsItemsPage({ category: 'ai', mediaType: 'all', offset: 0, limit: FEED_PAGE_SIZE, seed: activeSeed + 29 }),
        fetchUserUploadedNews({ limit: 40 }),
      ]);

      supabaseOffsetsRef.current = {
        'non_ai:long_video': verifiedLong.totalFetched,
        'non_ai:short_video': verifiedShort.totalFetched,
        'non_ai:image': verifiedImage.totalFetched,
        'non_ai:text': verifiedText.totalFetched,
        'ai:all': aiAll.totalFetched,
      };
      setSupabaseHasMore({
        'non_ai:long_video': verifiedLong.hasMore,
        'non_ai:short_video': verifiedShort.hasMore,
        'non_ai:image': verifiedImage.hasMore,
        'non_ai:text': verifiedText.hasMore,
        'ai:all': aiAll.hasMore,
      });

      const userNonAi = userUploaded.filter((u) => u.newsCategory !== 'ai');
      const userAi = userUploaded.filter((u) => u.newsCategory === 'ai' && isStrictAiArticle(u));

      const supaNonAi = [
        ...userNonAi,
        ...seededShuffle(
          [...verifiedLong.articles, ...verifiedShort.articles, ...verifiedImage.articles, ...verifiedText.articles],
          activeSeed
        ),
      ];
      supabaseOffsetsRef.current['non_ai:all'] = supaNonAi.length;
      setSupabaseHasMore((prev) => ({
        ...prev,
        'non_ai:all': verifiedLong.hasMore || verifiedShort.hasMore || verifiedImage.hasMore || verifiedText.hasMore,
      }));
      const supaAi = [...userAi, ...aiAll.articles.filter(isStrictAiArticle)];

      if (supaAi.length > 0) {
        setAiNews(supaAi);
      }

      if (supaNonAi.length > 0) {
        setUsingSupabaseNewsItems(true);
        setRealNews(supaNonAi);
        saveToLocalStorage(supaNonAi);
        setHasMoreVideos({ long: verifiedLong.hasMore, short: verifiedShort.hasMore });
        setHasMoreNews(verifiedImage.hasMore || verifiedText.hasMore);
        setInitialFeedLoaded(true);
        setLoading(false);
        return;
      }

      // 2. Fallback when `news_items` has not yet been seeded by daily sync:
      // PARALLEL: Fetch from API AND Supabase archive simultaneously
      const [newsResult, archiveLongRes, archiveShortRes, archiveNewsRes] = await Promise.allSettled([
        supabase.functions.invoke('fetch-news', {
          body: {
            category: selectedCategory === 'all' ? 'general' : selectedCategory,
            pageSize: 30,
            page: 1,
            query: searchText || undefined,
            bypassCache: true, // Force fresh fetch on app init
          },
        }),
        getHistoricalFeed('long', 0, 15),
        getHistoricalFeed('short', 0, 15),
        getHistoricalNewsFeed(0, 20),
      ]);

      let newsArticles: MediaNewsArticle[] = [];
      const headlines: string[] = [];

      const newsData = newsResult.status === 'fulfilled' ? newsResult.value.data : null;
      if (newsData?.success && newsData.articles?.length > 0) {
        newsArticles = newsData.articles.map((article: any) => ({
          ...article,
          mediaType: article.mediaType || classifyMediaType(article),
          isDebunked: false,
          _source: 'live' as const,
          _fetchedAt: new Date().toISOString(),
        }));
        newsData.articles.forEach((a: any) => headlines.push(a.title));
        setHasMoreNews(newsData.articles.length >= 30);
      }

      const archiveLong = archiveLongRes.status === 'fulfilled' ? archiveLongRes.value.articles : [];
      const archiveShort = archiveShortRes.status === 'fulfilled' ? archiveShortRes.value.articles : [];
      const archiveNews = archiveNewsRes.status === 'fulfilled' ? archiveNewsRes.value.articles : [];

      const longSeedQuery = searchText ? `${searchText} India latest news report` : undefined;
      const shortSeedQuery = searchText ? `${searchText} India shorts breaking` : undefined;

      // Client-side YouTube fetch + Parallel Supabase Edge Function YouTube fetch (rotates 10 DB keys in public.youtube_api_keys)
      // Existing frontend logic and keys remain 100% active and untouched
      const [dualSync, trendingLong, trendingShort, edgeYtLong, edgeYtShort] = await Promise.allSettled([
        dualSyncHeadlinesToYouTube(headlines, 2),
        fetchTrendingVideos('long', 15, null, longSeedQuery),
        fetchTrendingVideos('short', 15, null, shortSeedQuery),
        supabase.functions.invoke('fetch-youtube', { body: { type: 'long', maxResults: 15 } }),
        supabase.functions.invoke('fetch-youtube', { body: { type: 'short', maxResults: 15 } }),
      ]);

      let longVideos: MediaNewsArticle[] = [];
      let shortVideos: MediaNewsArticle[] = [];

      if (dualSync.status === 'fulfilled') {
        longVideos.push(...dualSync.value.long);
        shortVideos.push(...dualSync.value.short);
      }

      if (trendingLong.status === 'fulfilled') {
        const existingIds = new Set(longVideos.map(v => v.videoId));
        const newOnes = trendingLong.value.articles.filter(a => !existingIds.has(a.videoId));
        longVideos.push(...newOnes);
        setYtPageTokens(prev => ({ ...prev, long: trendingLong.value.nextPageToken }));
      }

      if (trendingShort.status === 'fulfilled') {
        const existingIds = new Set(shortVideos.map(v => v.videoId));
        const newOnes = trendingShort.value.articles.filter(a => !existingIds.has(a.videoId));
        shortVideos.push(...newOnes);
        setYtPageTokens(prev => ({ ...prev, short: trendingShort.value.nextPageToken }));
      }

      // Merge unique videos from parallel Supabase Edge Function pool (DB rotated keys)
      let edgeVideosCount = 0;
      if (edgeYtLong.status === 'fulfilled' && edgeYtLong.value?.data?.articles?.length > 0) {
        const existingLongIds = new Set(longVideos.map(v => v.videoId));
        const uniqueEdgeLong = (edgeYtLong.value.data.articles as MediaNewsArticle[]).filter(a => a.videoId && !existingLongIds.has(a.videoId));
        longVideos.push(...uniqueEdgeLong);
        edgeVideosCount += uniqueEdgeLong.length;
      }

      if (edgeYtShort.status === 'fulfilled' && edgeYtShort.value?.data?.articles?.length > 0) {
        const existingShortIds = new Set(shortVideos.map(v => v.videoId));
        const uniqueEdgeShort = (edgeYtShort.value.data.articles as MediaNewsArticle[]).filter(a => a.videoId && !existingShortIds.has(a.videoId));
        shortVideos.push(...uniqueEdgeShort);
        edgeVideosCount += uniqueEdgeShort.length;
      }

      if (edgeVideosCount > 0) {
        console.log(`[Supabase YouTube Pool] Successfully fetched ${edgeVideosCount} videos via Edge Function`);
      }

      // Ensure every item has _source tag and _fetchedAt - MANDATORY
      const nowISO = new Date().toISOString();
      const allLive = [...longVideos, ...shortVideos, ...newsArticles];
      const allArchive = [...archiveLong, ...archiveShort, ...archiveNews];
      allLive.forEach(a => { if (!a._source) a._source = 'live'; a._fetchedAt = nowISO; });
      allArchive.forEach(a => { if (!a._source) a._source = 'archived'; });
      // STRICT MERGE: Today's (green) on top, historical (purple) below
      const merged = strictMergeDedup([], [...allLive, ...allArchive]);

      // Sort: items from last 24h (green dot) on top, then by publishedAt desc
      const twentyFourHoursAgo = Date.now() - 24 * 60 * 60 * 1000;
      merged.sort((a, b) => {
        const aTime = new Date(a._fetchedAt || a.publishedAt || '').getTime();
        const bTime = new Date(b._fetchedAt || b.publishedAt || '').getTime();
        const aIsLive = aTime >= twentyFourHoursAgo;
        const bIsLive = bTime >= twentyFourHoursAgo;
        if (aIsLive && !bIsLive) return -1;
        if (bIsLive && !aIsLive) return 1;
        return Date.parse(b.publishedAt || '') - Date.parse(a.publishedAt || '');
      });

      // Register all in global dedup
      merged.forEach(registerSeen);

      setRealNews(merged);
      setHasMoreVideos({ long: true, short: true });
      setHasMoreNews(true);

      // Save first 10 to localStorage for instant open
      saveToLocalStorage(merged);

      // Auto-archive all successful article fetches
      if (newsArticles.length > 0) {
        archiveNewsToCache(buildNewsCacheKey(1, 30), newsArticles).catch(() => {});
      }

      const longCount = merged.filter(a => a.mediaType === 'long_video').length;
      const shortCount = merged.filter(a => a.mediaType === 'short_video').length;
      console.log(`[News] Loaded: ${longCount} long videos, ${shortCount} reels, ${merged.length - longCount - shortCount} articles (live+archive)`);

    } catch (error) {
      console.error('Error fetching news:', error);
      // NEVER clear content - try archive fallback
      try {
        const [archiveLong, archiveShort, archiveNews] = await Promise.all([
          getHistoricalFeed('long', 0, 15),
          getHistoricalFeed('short', 0, 15),
          getHistoricalNewsFeed(0, 20),
        ]);
        const archiveAll = [...archiveLong.articles, ...archiveShort.articles, ...archiveNews.articles];
        if (archiveAll.length > 0) {
          setRealNews(prev => prev.length > 0 ? prev : archiveAll);
        }
      } catch { /* silent */ }
    } finally {
      setInitialFeedLoaded(true);
      setLoading(false);
    }
  }, [feedSeed, selectedCategory, debouncedSearchQuery, runLiveSearch, searchApiCacheFirst, archiveNewsToCache, buildNewsCacheKey]);

  // Load more news articles (infinite scroll for text/image/all or AI/Debunked from Supabase news_items)
  const handleLoadMoreNews = useCallback(async (viewOverride?: NewsTopTab, mediaTypeOverride?: MediaType | 'all') => {
    if (loadingMoreNews) return;
    setLoadingMoreNews(true);
    const targetView = viewOverride ?? activeView;
    const targetMedia = mediaTypeOverride ?? (activeMediaTab === 'all' ? 'all' : (activeMediaTab as MediaType));

    if (usingSupabaseNewsItems || targetView === 'ai') {
      try {
        const cat = mapViewToCategory(targetView);
        const key = `${cat}:${targetMedia}`;
        if (supabaseHasMore[key] !== false) {
          await loadSupabaseSectionPage(targetView, targetMedia, false);
        }
      } finally {
        setLoadingMoreNews(false);
      }
      return;
    }

    const nextPage = newsPage + 1;

    try {
      // PARALLEL: fetch from API AND archive simultaneously
      const [apiResult, archiveResult] = await Promise.allSettled([
        supabase.functions.invoke('fetch-news', {
          body: {
            category: selectedCategory === 'all' ? 'general' : selectedCategory,
            pageSize: 20,
            page: nextPage,
            query: searchQuery || undefined,
          },
        }),
        getHistoricalNewsFeed(archiveOffset.news, 20),
      ]);

      const apiData = apiResult.status === 'fulfilled' ? apiResult.value.data : null;
      let apiArticles: MediaNewsArticle[] = [];
      if (apiData?.success && apiData.articles?.length > 0) {
        apiArticles = apiData.articles.map((article: any) => ({
          ...article,
          mediaType: article.mediaType || classifyMediaType(article),
          isDebunked: false,
          _source: 'live' as const,
          _fetchedAt: new Date().toISOString(),
        }));
        setNewsPage(nextPage);
        archiveNewsToCache(buildNewsCacheKey(nextPage, 20), apiArticles).catch(() => {});
      }

      const archiveArticles = archiveResult.status === 'fulfilled' ? archiveResult.value.articles : [];
      // Tag sources
      apiArticles.forEach(a => { if (!a._source) a._source = 'live'; });
      archiveArticles.forEach(a => { if (!a._source) a._source = 'archived'; });
      if (archiveArticles.length > 0) {
        setArchiveOffset(prev => ({ ...prev, news: prev.news + 60 }));
      }

      const combined = [...apiArticles, ...archiveArticles];
      if (combined.length > 0) {
        setRealNews(prev => {
          const merged = strictMergeDedup(prev, combined);
          merged.forEach(registerSeen);
          return merged;
        });
      }
      // NEVER stop - always keep fetching
      setHasMoreNews(true);
    } catch {
      // Fallback to archive on error
      try {
        const currentOffset = archiveOffset.news;
        const archiveResult = await getHistoricalNewsFeed(currentOffset, 20);
        if (archiveResult.articles.length > 0) {
          setRealNews(prev => strictMergeDedup(prev, archiveResult.articles));
          setArchiveOffset(prev => ({ ...prev, news: currentOffset + 60 }));
          setHasMoreNews(archiveResult.hasMore);
        }
      } catch { /* silent */ }
    } finally {
      setLoadingMoreNews(false);
    }
  }, [
    loadingMoreNews,
    activeView,
    activeMediaTab,
    usingSupabaseNewsItems,
    supabaseHasMore,
    loadSupabaseSectionPage,
    newsPage,
    selectedCategory,
    searchQuery,
    archiveNewsToCache,
    buildNewsCacheKey,
    archiveOffset.news,
  ]);

  // Varying queries for reel quality - prioritize high-action video content
  const longVideoQueries = [
    'India news today trending latest report',
    'India breaking news analysis today',
    'India political news latest update',
    'India technology business news today',
    'India world news documentary report',
    'India defence military news today',
    'international world breaking news today',
    'global politics economy news latest',
    'India national news live report today',
    'India science space ISRO news today',
  ];
  const shortVideoQueries = [
    'India breaking news viral shorts action',
    'trending India news shorts highlight today',
    'India latest breaking shorts clip live',
    'India viral news moments shorts action',
    'world breaking news shorts highlight',
    'international news shorts viral today',
    'India national politics shorts breaking',
    'India defence action shorts news today',
    'global news highlights shorts viral',
    'India live action news shorts trending',
  ];
  const [longQueryIndex, setLongQueryIndex] = useState(0);
  const [shortQueryIndex, setShortQueryIndex] = useState(0);

  // Load more YouTube videos (Supabase news_items first, legacy fallback if unseeded)
  const handleLoadMoreVideos = useCallback(async (type: 'long' | 'short', viewOverride?: NewsTopTab) => {
    const isLoading = type === 'long' ? loadingMoreLong : loadingMoreShort;
    if (isLoading) return;

    const targetView = viewOverride ?? activeView;
    const mediaType: MediaType = type === 'long' ? 'long_video' : 'short_video';

    if (type === 'long') setLoadingMoreLong(true);
    else setLoadingMoreShort(true);

    if (usingSupabaseNewsItems || targetView === 'ai') {
      try {
        const cat = mapViewToCategory(targetView);
        const key = `${cat}:${mediaType}`;
        if (supabaseHasMore[key] !== false) {
          const page = await loadSupabaseSectionPage(targetView, mediaType, false);
          if (targetView === 'non_ai') {
            setHasMoreVideos((prev) => ({ ...prev, [type]: page.hasMore }));
          }
        }
      } finally {
        if (type === 'long') setLoadingMoreLong(false);
        else setLoadingMoreShort(false);
      }
      return;
    }

    const activeToken = type === 'long' ? ytPageTokens.long : ytPageTokens.short;
    const searchText = searchQuery.trim();
    const queryFromSearch = searchText
      ? type === 'long'
        ? `${searchText} India latest news report`
        : `${searchText} India shorts breaking`
      : undefined;

    try {
      // PARALLEL: Fetch from API and archive at the same time
      const runApiFetch = async (): Promise<{ articles: MediaNewsArticle[]; nextPageToken: string | null }> => {
        if (areAllKeysExhausted()) return { articles: [], nextPageToken: null };
        try {
          if (activeToken) {
            const result = await fetchTrendingVideos(type, 10, activeToken, queryFromSearch);
            if (result.articles.length > 0) return result;
          }
          // Rotate queries for fresh results
          if (queryFromSearch) {
            return fetchTrendingVideos(type, 10, null, queryFromSearch);
          }
          if (type === 'long') {
            const qi = longQueryIndex % longVideoQueries.length;
            setLongQueryIndex(prev => prev + 1);
            return fetchTrendingVideos(type, 10, null, longVideoQueries[qi]);
          }
          const qi = shortQueryIndex % shortVideoQueries.length;
          setShortQueryIndex(prev => prev + 1);
          return fetchTrendingVideos(type, 10, null, shortVideoQueries[qi]);
        } catch {
          return { articles: [], nextPageToken: null };
        }
      };

      const currentOffset = archiveOffset[type];
      // PARALLEL: Fetch from client API, Supabase archive, and Supabase Edge Function YouTube pool simultaneously
      const [apiResult, archiveResult, edgeResult] = await Promise.allSettled([
        runApiFetch(),
        getHistoricalFeed(type, currentOffset, 15),
        supabase.functions.invoke('fetch-youtube', { body: { type, maxResults: 10 } }),
      ]);

      const apiArticles = apiResult.status === 'fulfilled' ? apiResult.value.articles : [];
      const archiveArticles = archiveResult.status === 'fulfilled' ? archiveResult.value.articles : [];
      const edgeArticles: MediaNewsArticle[] = (edgeResult.status === 'fulfilled' && edgeResult.value?.data?.articles)
        ? edgeResult.value.data.articles
        : [];

      if (edgeArticles.length > 0) {
        console.log(`[Supabase YouTube Pool] Successfully fetched ${edgeArticles.length} videos via Edge Function`);
      }

      if (archiveResult.status === 'fulfilled' && archiveResult.value.articles.length > 0) {
        setArchiveOffset(prev => ({ ...prev, [type]: currentOffset + 50 }));
      }

      // Tag sources
      apiArticles.forEach(a => { if (!a._source) a._source = 'live'; });
      archiveArticles.forEach(a => { if (!a._source) a._source = 'archived'; });
      edgeArticles.forEach(a => { if (!a._source) a._source = 'live'; });
      const combined = [...apiArticles, ...archiveArticles, ...edgeArticles];

      if (combined.length > 0) {
        setRealNews(prev => {
          const merged = strictMergeDedup(prev, combined);
          merged.forEach(registerSeen);
          return merged;
        });
      }

      setYtPageTokens(prev => ({ ...prev, [type]: (apiResult.status === 'fulfilled' ? apiResult.value.nextPageToken : null) || null }));
      // NEVER stop - always keep fetching
      setHasMoreVideos(prev => ({
        ...prev,
        [type]: true,
      }));
    } catch (err) {
      console.error(`[LoadMore] ${type} error:`, err);
    } finally {
      if (type === 'long') setLoadingMoreLong(false);
      else setLoadingMoreShort(false);
    }
  }, [
    loadingMoreLong,
    loadingMoreShort,
    activeView,
    usingSupabaseNewsItems,
    supabaseHasMore,
    loadSupabaseSectionPage,
    ytPageTokens.long,
    ytPageTokens.short,
    longQueryIndex,
    shortQueryIndex,
    searchQuery,
    archiveOffset,
  ]);

  // Debounce inline typing cleanly without firing partial searches while user is typing in the open modal
  useEffect(() => {
    if (searchOpen) return;
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 450);
    return () => clearTimeout(timer);
  }, [searchQuery, searchOpen]);

  useEffect(() => { fetchNews(); }, [fetchNews]);

  // Ensure every (non_ai | ai) x (all | long_video | short_video | image | text) combo loads 30 items from Supabase on switch
  useEffect(() => {
    if (debouncedSearchQuery.trim()) return;
    const cat = mapViewToCategory(activeView);
    const media = activeMediaTab === 'all' ? 'all' : (activeMediaTab as MediaType);
    const key = `${cat}:${media}`;
    if (supabaseOffsetsRef.current[key] === undefined) {
      loadSupabaseSectionPage(activeView, media, false).catch(() => {});
    }
  }, [activeView, activeMediaTab, debouncedSearchQuery, loadSupabaseSectionPage]);

  const handleVerifyArticle = async (article: MediaNewsArticle) => {
    setVerifyingId(article.id);
    try {
      const { data, error } = await supabase.functions.invoke('verify-fact', {
        body: { content: `${article.title}\n\n${article.description}`, contentType: 'news' },
      });
      if (error) throw error;
      if (data?.success) {
        const verdictEmoji = data.verdict === 'Real' ? '✅' : 'ℹ️';
        toast.success(`${verdictEmoji} ${data.verdict} (${data.trustScore}% trust)\n${data.reasoning}`, { duration: 6000 });
      } else {
        toast.error('Verification failed. Please try again.');
      }
    } catch {
      toast.error('Failed to verify article.');
    } finally {
      setVerifyingId(null);
    }
  };

  // Scroll progress bar
  const [scrollProgress, setScrollProgress] = useState(0);
  useEffect(() => {
    const handleScroll = () => {
      const scrollHeight = document.documentElement.scrollHeight - window.innerHeight;
      if (scrollHeight > 0) {
        setScrollProgress((window.scrollY / scrollHeight) * 100);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <Layout>
      {/* Scroll progress bar */}
      <div className="fixed top-0 left-0 right-0 z-[60] h-[3px] bg-transparent">
        <div
          className="h-full bg-primary transition-[width] duration-100 ease-out"
          style={{ width: `${scrollProgress}%` }}
        />
      </div>
      <div className="container mx-auto px-3 sm:px-4 pt-0 pb-32 min-w-0 max-w-full overflow-x-clip">
        {/* ROW 1 — unified compact YouTube-style header aligned with mobile sidebar trigger */}
        <div className="sticky top-0 z-40 flex h-14 max-h-14 flex-row items-center justify-between gap-2 bg-background/95 pl-14 pr-0 backdrop-blur-xl md:pl-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <h1 className="font-heading text-base md:text-lg font-semibold leading-none whitespace-nowrap">News</h1>
            <button
              type="button"
              data-compact-pill
              onClick={() => window.dispatchEvent(new CustomEvent('averia:create-news'))}
              className="h-8 w-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] active:scale-95 flex items-center justify-center transition"
              aria-label="Create news"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant="ghost"
              size="icon"
              data-compact-pill
              onClick={openFreshSearchModal}
              className="h-9 w-9 shrink-0 rounded-full"
              aria-label="Open Channi search"
            >
              <Search className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              data-compact-pill
              onClick={() => fetchNews(true)}
              disabled={loading || liveSearching}
              className="h-9 w-9 shrink-0 rounded-full"
              aria-label="Refresh news"
            >
              <RefreshCw className={`h-4 w-4 ${loading || liveSearching ? 'animate-spin' : ''}`} />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  data-compact-pill
                  data-active="true"
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs !bg-white !text-black font-semibold shadow-sm hover:opacity-95 active:scale-95 transition shrink-0"
                  aria-label="Switch news category"
                >
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      activeView === 'non_ai' ? 'bg-emerald-500' : 'bg-sky-500'
                    }`}
                  />
                  <span>{activeView === 'non_ai' ? 'Non-AI' : 'AI'}</span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-75" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40 z-[120]">
                {([
                  { id: 'non_ai', label: 'Non-AI', dot: 'bg-emerald-500' },
                  { id: 'ai', label: 'AI', dot: 'bg-sky-500' },
                ] as const).map((opt) => (
                  <DropdownMenuItem
                    key={opt.id}
                    onClick={() => setActiveView(opt.id)}
                    className="flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${opt.dot}`} />
                      <span className={activeView === opt.id ? 'font-semibold' : ''}>{opt.label}</span>
                    </span>
                    {activeView === opt.id && <Check className="h-3.5 w-3.5 text-primary" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <NewsSectionGrid
            realNews={realNews}
            aiNews={aiNews}
            activeView={activeView}
            onActiveViewChange={setActiveView}
            activeMediaTab={activeMediaTab}
            onActiveMediaTabChange={setActiveMediaTab}
            initialFeedLoaded={initialFeedLoaded}
            onVerify={handleVerifyArticle}
            verifyingId={verifyingId}
            onLoadMoreVideos={handleLoadMoreVideos}
            onLoadMoreNews={handleLoadMoreNews}
            hasMoreVideos={
              usingSupabaseNewsItems
                ? {
                    long: supabaseHasMore[`${mapViewToCategory(activeView)}:long_video`] ?? true,
                    short: supabaseHasMore[`${mapViewToCategory(activeView)}:short_video`] ?? true,
                  }
                : hasMoreVideos
            }
            hasMoreNews={
              usingSupabaseNewsItems
                ? (supabaseHasMore[`${mapViewToCategory(activeView)}:${activeMediaTab === 'all' ? 'all' : activeMediaTab}`] ?? true)
                : hasMoreNews
            }
            hasMoreAi={supabaseHasMore[`ai:${activeMediaTab === 'all' ? 'all' : activeMediaTab}`] ?? true}
            loadingMoreNews={loadingMoreNews}
            loadingMoreLong={loadingMoreLong}
            loadingMoreShort={loadingMoreShort}
            categories={categories}
            selectedCategory={selectedCategory}
            onCategoryChange={(v) => setSelectedCategory(v as NewsCategory | 'all')}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            activeSearchQuery={debouncedSearchQuery}
            unifiedSearchItems={unifiedSearchItems}
            searchingLive={liveSearching}
            onClearSearch={() => {
              lastSyncedSearchRef.current = '';
              setSearchQuery('');
              setDebouncedSearchQuery('');
              setUnifiedSearchItems([]);
            }}
            onActiveArticleChange={setActiveArticleContext}
            externalOpenArticle={externalOpenArticle}
            onExternalArticleHandled={() => setExternalOpenArticle(null)}
            onUserNewsCreated={handleUserNewsCreated}
          />

        {searchOpen && (
          <div className="fixed inset-0 z-[150] bg-background/95 backdrop-blur-2xl flex flex-col overflow-y-auto" role="dialog" aria-modal="true" aria-label="Channi news search">
            {/* Professional Search Header Bar — aligned cleanly with mobile sidebar trigger & desktop sidebar */}
            <header className="sticky top-0 z-10 border-b border-white/[0.08] bg-background/95 backdrop-blur-xl px-3 pl-14 md:pl-6 py-2.5">
              <div className="mx-auto flex w-full max-w-4xl items-center gap-2">
                <div className="flex h-11 flex-1 items-center rounded-full border border-white/[0.12] bg-white/[0.06] focus-within:border-white/30 px-4 shadow-sm transition">
                  <Search className="mr-2.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  <input
                    ref={searchInputRef}
                    value={searchQuery}
                    onFocus={() => setSearchFocused(true)}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        submitSearchQuery(searchQuery);
                      } else if (event.key === 'Escape') {
                        setSearchOpen(false);
                      }
                    }}
                    placeholder="Search news..."
                    className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
                  />
                </div>
                <Button
                  variant="secondary"
                  disabled={liveSearching}
                  onClick={() => submitSearchQuery(searchQuery)}
                  className="h-10 px-4 rounded-full shrink-0 font-medium"
                >
                  {liveSearching ? 'Searching...' : 'Search'}
                </Button>
                <Button variant="ghost" size="icon" onClick={() => setSearchOpen(false)} className="h-10 w-10 rounded-full shrink-0" aria-label="Close search">
                  <X className="h-5 w-5" />
                </Button>
              </div>
            </header>

            <div className="mx-auto flex w-full max-w-4xl flex-col px-3 pb-16 pt-4 md:px-6">
              {/* Search History shown immediately on focus / open */}
              {searchFocused && searchHistory.length > 0 && (
                <div className="rounded-2xl border border-white/[0.08] bg-card/80 p-3">
                  <p className="px-1.5 pb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Recent Searches
                  </p>
                  <div className="space-y-0.5">
                    {searchHistory
                      .filter((item) => !searchQuery.trim() || item.toLowerCase().includes(searchQuery.trim().toLowerCase()))
                      .map((item) => (
                        <div
                          key={item}
                          className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 hover:bg-white/[0.06] transition"
                        >
                          <button
                            type="button"
                            data-compact-pill
                            onClick={() => submitSearchQuery(item)}
                            className="flex-1 min-w-0 flex items-center gap-2.5 text-left text-sm text-foreground"
                          >
                            <History className="h-4 w-4 text-muted-foreground shrink-0" />
                            <span className="truncate">{item}</span>
                          </button>
                          <button
                            type="button"
                            data-compact-pill
                            onClick={() => removeSearchHistoryItem(item)}
                            className="h-7 w-7 rounded-full hover:bg-white/[0.1] flex items-center justify-center text-muted-foreground hover:text-foreground shrink-0"
                            aria-label={`Remove ${item} from search history`}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              <div className="mt-4 flex flex-wrap gap-2">
                {categories.map((category) => (
                  <Button
                    key={category.value}
                    variant={selectedCategory === category.value ? 'secondary' : 'outline'}
                    onClick={() => { setSelectedCategory(category.value); setSearchOpen(false); }}
                    className="rounded-full"
                  >
                    {category.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        )}

      </div>
      <NewsAveriaChatDock activeArticleContext={activeArticleContext} />
    </Layout>
  );
}

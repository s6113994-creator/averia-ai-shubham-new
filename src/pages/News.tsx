import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { Search, RefreshCw, Plus, X, ChevronDown, Check, History, ArrowLeft, Loader2 } from 'lucide-react';
import { NewsAveriaChatDock } from '@/components/news/NewsAveriaChatDock';
import { NewsMediaCard } from '@/components/news/NewsMediaCard';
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
  SEARCH_FETCH_TARGET,
  computeQueryRelevanceScore,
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
import { useUserNewsActivity } from '@/hooks/useUserNewsActivity';
import { buildUserBehaviorProfile, rankFeedByUserBehavior, recordSearchInterestSignal } from '@/lib/upNextRecommender';
import { storeTrustedNewsContext } from '@/lib/aegisDataFactory';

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
const MAX_SEARCH_HISTORY = 15;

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
  const { likedItems, savedItems, watchHistory } = useUserNewsActivity();
  const userBehaviorProfile = useMemo(
    () => buildUserBehaviorProfile({ likedItems, savedItems, watchHistory }),
    [likedItems, savedItems, watchHistory],
  );
  const behaviorProfileRef = useRef(userBehaviorProfile);
  behaviorProfileRef.current = userBehaviorProfile;
  const [realNews, setRealNews] = useState<MediaNewsArticle[]>(() => (loadFromLocalStorage() || []).filter(isCleanHighSignalArticle));
  const [aiNews, setAiNews] = useState<MediaNewsArticle[]>([]);
  const [activeArticleContext, setActiveArticleContext] = useState<MediaNewsArticle | null>(null);
  const [externalOpenArticle, setExternalOpenArticle] = useState<MediaNewsArticle | null>(
    () => ((location.state as any)?.openArticle as MediaNewsArticle | undefined) || null,
  );
  const [searchArticlePool, setSearchArticlePool] = useState<MediaNewsArticle[]>([]);
  const [searchSuspended, setSearchSuspended] = useState(false);
  const [activeView, setActiveView] = useState<NewsTopTab>('non_ai');
  const [activeMediaTab, setActiveMediaTab] = useState<string>('long_video');
  const [feedSeed, setFeedSeed] = useState<number>(() => createFeedSeed());
  const [initialFeedLoaded, setInitialFeedLoaded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchSubmittedQuery, setSearchSubmittedQuery] = useState('');
  const [searchPageResults, setSearchPageResults] = useState<MediaNewsArticle[]>([]);
  const [searchVisibleCount, setSearchVisibleCount] = useState<number>(SEARCH_BATCH_SIZE);
  const searchScrollContainerRef = useRef<HTMLDivElement>(null);
  const searchSentinelRef = useRef<HTMLDivElement>(null);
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
      setSearchPageResults((prev) => prev.filter(isArticlePlayable));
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
    setSearchSuspended(false);
    setSearchArticlePool([]);
    setSearchFocused(true);
    setSearchOpen(true);
  }, []);

  useEffect(() => {
    const onOpenSearchEvent = () => openFreshSearchModal();
    window.addEventListener('averia:open-news-search', onOpenSearchEvent);
    return () => window.removeEventListener('averia:open-news-search', onOpenSearchEvent);
  }, [openFreshSearchModal]);

  useEffect(() => {
    if (!searchOpen || searchVisibleCount >= searchPageResults.length) return;
    const sentinel = searchSentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSearchVisibleCount((prev) => Math.min(searchPageResults.length, prev + SEARCH_BATCH_SIZE));
        }
      },
      { root: searchScrollContainerRef.current, rootMargin: '280px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [searchOpen, searchVisibleCount, searchPageResults.length]);

  const runLiveSearch = useCallback(async (queryText: string, forceSync = false) => {
    const q = queryText.trim();
    if (!q) return;
    const reqId = ++searchRequestIdRef.current;
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    // Dedicated Search Page 100-item fetch rendered in 30 -> 60 -> 90... batches (does NOT pollute News home feed)
    setSearchSubmittedQuery(q);
    setSearchPageResults([]);
    setSearchVisibleCount(SEARCH_BATCH_SIZE);
    setLiveSearching(true);
    try {
      // 1. Search Supabase first across Trusted & AI Assist stores (up to 100 items)
      const initialDbMatches = (await searchNewsItemsSupabaseFirst({
        query: q,
        category: 'all',
        limit: SEARCH_FETCH_TARGET,
      }))
        .map(normalizeDisplayArticle)
        .filter(isCleanHighSignalArticle)
        .filter(isArticlePlayable);

      if (reqId !== searchRequestIdRef.current) return;
      if (initialDbMatches.length > 0) {
        setSearchPageResults(initialDbMatches);
      }

      // 2–4. When Supabase lacks enough targeted matches (<30), fetch up to 100 items across active bases -> Genesis 10 subagents/10 rules -> store by category in Supabase
      const normalizedKey = q.toLowerCase();
      let syncedFallbackItems: MediaNewsArticle[] = [];
      if (initialDbMatches.length < SEARCH_BATCH_SIZE || forceSync || lastSyncedSearchRef.current !== normalizedKey) {
        lastSyncedSearchRef.current = normalizedKey;
        try {
          const syncResp = await fetch('/api/news/search-sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({ query: q, maxItems: SEARCH_FETCH_TARGET }),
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

      // 5. Re-query refreshed Supabase store for up to 100 verified Search results (rendered 30 -> 60 -> 90...)
      const dbMatches = await searchNewsItemsSupabaseFirst({
        query: q,
        category: 'all',
        limit: SEARCH_FETCH_TARGET,
      });

      if (reqId !== searchRequestIdRef.current) return;
      let finalMatches = dbMatches.length > 0 ? dbMatches : syncedFallbackItems;

      if (finalMatches.length === 0) {
        const [newsRes, ytLongRes, ytShortRes] = await Promise.allSettled([
          supabase.functions.invoke('fetch-news', {
            body: {
              category: 'general',
              pageSize: SEARCH_BATCH_SIZE,
              page: 1,
              query: q,
              bypassCache: true,
            },
          }),
          fetchTrendingVideos('long', 15, null, `${q} news`),
          fetchTrendingVideos('short', 12, null, `${q} shorts`),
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
      const scoredMatches = finalMatches
        .map(normalizeDisplayArticle)
        .filter(isCleanHighSignalArticle)
        .filter(isArticlePlayable)
        .map((article) => ({
          article,
          relevance: computeQueryRelevanceScore(article, q),
        }))
        .filter((entry) => entry.relevance > 0);

      scoredMatches.sort((a, b) => {
        if (b.relevance !== a.relevance) return b.relevance - a.relevance;
        return Date.parse(b.article.publishedAt || '') - Date.parse(a.article.publishedAt || '');
      });

      const seen = new Set<string>();
      const cleanMatches: MediaNewsArticle[] = [];
      for (const entry of scoredMatches) {
        const key = entry.article.videoId || entry.article.url || entry.article.id;
        if (seen.has(key)) continue;
        seen.add(key);
        cleanMatches.push(entry.article);
        if (cleanMatches.length >= SEARCH_FETCH_TARGET) break;
      }

      setSearchPageResults(cleanMatches);
    } catch (err: any) {
      if (err?.name !== 'AbortError' && reqId === searchRequestIdRef.current) {
        toast.error('Search failed. Showing available results.');
      }
    } finally {
      if (reqId === searchRequestIdRef.current) {
        setLiveSearching(false);
      }
    }
  }, []);

  const submitSearchQuery = useCallback((rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q) return;
    recordSearchHistory(q);
    recordSearchInterestSignal(q);
    lastSyncedSearchRef.current = '';
    setSearchFocused(false);
    setSearchQuery('');
    setSearchOpen(true);
    void runLiveSearch(q, false);
  }, [recordSearchHistory, runLiveSearch]);

  const handleOpenSearchCard = useCallback((article: MediaNewsArticle) => {
    setSearchArticlePool([article, ...searchPageResults.filter((x) => x.id !== article.id)]);
    setSearchSuspended(true);
    setSearchOpen(false);
    setExternalOpenArticle(article);
  }, [searchPageResults]);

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

      const supaNonAi = rankFeedByUserBehavior(
        [
          ...userNonAi,
          ...seededShuffle(
            [...verifiedLong.articles, ...verifiedShort.articles, ...verifiedImage.articles, ...verifiedText.articles],
            activeSeed
          ),
        ],
        behaviorProfileRef.current,
        activeSeed,
      );
      supabaseOffsetsRef.current['non_ai:all'] = supaNonAi.length;
      setSupabaseHasMore((prev) => ({
        ...prev,
        'non_ai:all': verifiedLong.hasMore || verifiedShort.hasMore || verifiedImage.hasMore || verifiedText.hasMore,
      }));
      const supaAi = rankFeedByUserBehavior(
        [...userAi, ...aiAll.articles.filter(isStrictAiArticle)],
        behaviorProfileRef.current,
        activeSeed + 5,
      );

      if (supaAi.length > 0) {
        setAiNews(supaAi);
      }

      if (supaNonAi.length > 0) {
        setUsingSupabaseNewsItems(true);
        setRealNews(supaNonAi);
        saveToLocalStorage(supaNonAi);
        storeTrustedNewsContext(
          supaNonAi.slice(0, 12).map(a => ({
            title: a.title,
            summary: a.description || a.content || a.title,
            evidence: a.source?.name ? `Verified feed: ${a.source.name}` : undefined,
            url: a.url,
            source: a.source?.name,
          }))
        );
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

      const longSeedQuery = undefined;
      const shortSeedQuery = undefined;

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

      // Sort: live (<24h) + behaviorally personalized order
      const rankedMerged = rankFeedByUserBehavior(merged, behaviorProfileRef.current, activeSeed);

      // Register all in global dedup
      rankedMerged.forEach(registerSeen);

      setRealNews(rankedMerged);
      setHasMoreVideos({ long: true, short: true });
      setHasMoreNews(true);

      // Save first 10 to localStorage for instant open
      saveToLocalStorage(rankedMerged);

      // Auto-archive all successful article fetches
      if (newsArticles.length > 0) {
        archiveNewsToCache(buildNewsCacheKey(1, 30), newsArticles).catch(() => {});
      }

      const longCount = rankedMerged.filter(a => a.mediaType === 'long_video').length;
      const shortCount = rankedMerged.filter(a => a.mediaType === 'short_video').length;
      console.log(`[News] Loaded: ${longCount} long videos, ${shortCount} reels, ${rankedMerged.length - longCount - shortCount} articles (live+archive)`);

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
  }, [feedSeed, selectedCategory, archiveNewsToCache, buildNewsCacheKey]);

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

  // Varying queries prioritizing Indian & Hindi latest trending news + global stories
  const longVideoQueries = [
    'India Hindi breaking news today live report',
    'Aaj Tak NDTV ABP India latest trending news',
    'India news today trending latest report',
    'भारत की ताजा बड़ी खबरें Hindi news today',
    'India political economy budget news update',
    'India technology startup AI news today',
    'India world geopolitics defence news today',
    'ISRO science space India latest news',
    'international world breaking news today',
    'India national business cricket latest news',
  ];
  const shortVideoQueries = [
    'India Hindi breaking news viral shorts today',
    'aaj tak abp india trending news shorts',
    'India breaking news viral shorts action',
    'trending India news shorts highlight today',
    'हिंदी ताजा खबर India news shorts',
    'India latest breaking shorts clip live',
    'world breaking news shorts highlight',
    'India national politics shorts breaking',
    'India defence space ISRO shorts news today',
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
    const queryFromSearch = undefined;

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

  useEffect(() => {
    if (!searchOpen) {
      setSearchFocused(false);
      return;
    }
    const frame = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [searchOpen]);

  useEffect(() => { fetchNews(); }, [fetchNews]);

  // Ensure every (non_ai | ai) x (all | long_video | short_video | image | text) combo loads 30 items from Supabase on switch
  useEffect(() => {
    const cat = mapViewToCategory(activeView);
    const media = activeMediaTab === 'all' ? 'all' : (activeMediaTab as MediaType);
    const key = `${cat}:${media}`;
    if (supabaseOffsetsRef.current[key] === undefined) {
      loadSupabaseSectionPage(activeView, media, false).catch(() => {});
    }
  }, [activeView, activeMediaTab, loadSupabaseSectionPage]);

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
                  <span>{activeView === 'non_ai' ? 'Trusted' : 'AI Assist'}</span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-75" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40 z-[120]">
                {([
                  { id: 'non_ai', label: 'Trusted', dot: 'bg-emerald-500' },
                  { id: 'ai', label: 'AI Assist', dot: 'bg-sky-500' },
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
            activeSearchQuery=""
            unifiedSearchItems={[]}
            searchingLive={false}
            onClearSearch={() => {
              lastSyncedSearchRef.current = '';
              setSearchQuery('');
              setSearchSubmittedQuery('');
              setSearchPageResults([]);
            }}
            onActiveArticleChange={setActiveArticleContext}
            externalOpenArticle={externalOpenArticle}
            externalArticlePool={searchArticlePool}
            onExternalArticleHandled={() => setExternalOpenArticle(null)}
            onExternalViewerClose={() => {
              setSearchArticlePool([]);
              if (searchSuspended) {
                setSearchSuspended(false);
                setSearchOpen(true);
              }
            }}
            onUserNewsCreated={handleUserNewsCreated}
          />

        {searchOpen && (
          <div ref={searchScrollContainerRef} className="fixed inset-0 z-[150] bg-background/95 backdrop-blur-2xl flex flex-col overflow-y-auto" role="dialog" aria-modal="true" aria-label="Channi news search">
            {/* Professional Search Header Bar — aligned cleanly with mobile sidebar trigger & desktop sidebar */}
            <header className="sticky top-0 z-10 border-b border-white/[0.08] bg-background/95 backdrop-blur-xl px-3 pl-14 md:pl-6 py-2.5">
              <div className="mx-auto flex w-full max-w-6xl items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setSearchOpen(false);
                    setSearchSuspended(false);
                  }}
                  className="h-10 w-10 rounded-full shrink-0"
                  aria-label="Back to news"
                >
                  <ArrowLeft className="h-5 w-5" />
                </Button>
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
                        setSearchSuspended(false);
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
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setSearchOpen(false);
                    setSearchSuspended(false);
                  }}
                  className="h-10 w-10 rounded-full shrink-0"
                  aria-label="Close search"
                >
                  <X className="h-5 w-5" />
                </Button>
              </div>
            </header>

            <div className="mx-auto flex w-full max-w-6xl flex-col px-3 pb-20 pt-4 md:px-6 space-y-4">
              {/* Capped Search History with internal scroll on focus */}
              {searchFocused && searchHistory.length > 0 && (
                <div className="mx-auto w-full max-w-4xl rounded-2xl border border-white/[0.08] bg-card/85 p-3 shadow-lg">
                  <p className="px-1.5 pb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Recent Searches
                  </p>
                  <div className="max-h-52 overflow-y-auto thin-scroll space-y-0.5 pr-1">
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

              {/* Topic Quick Filters when browsing before a query is submitted */}
              {!searchSubmittedQuery && !liveSearching && (
                <div className="mx-auto w-full max-w-4xl flex flex-wrap gap-2">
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
              )}

              {/* Dedicated 25-item Search Results Batch (No subsections, no result count banner, clickable cards for all 4 formats) */}
              {(searchSubmittedQuery || liveSearching) && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    {liveSearching ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                        <span className="truncate">Finding &amp; verifying news for &ldquo;{searchSubmittedQuery}&rdquo;...</span>
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1 text-foreground/90 font-medium">
                        <Search className="h-3 w-3 text-muted-foreground shrink-0" />
                        <span className="truncate">{searchSubmittedQuery}</span>
                      </span>
                    )}
                  </div>

                  {liveSearching && searchPageResults.length === 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                      {[...Array(8)].map((_, idx) => (
                        <div key={idx} className="glass-card rounded-xl overflow-hidden animate-pulse">
                          <div className="h-44 w-full bg-white/[0.06]" />
                          <div className="p-3.5 space-y-2.5">
                            <div className="h-3.5 w-1/3 rounded bg-white/[0.08]" />
                            <div className="h-4 w-full rounded bg-white/[0.08]" />
                            <div className="h-3.5 w-2/3 rounded bg-white/[0.06]" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : searchPageResults.length > 0 ? (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 min-w-0">
                        {searchPageResults.slice(0, searchVisibleCount).map((article) => (
                          <NewsMediaCard
                            key={article.id}
                            article={article}
                            onVerify={() => handleVerifyArticle(article)}
                            isVerifying={verifyingId === article.id}
                            onOpen={() => handleOpenSearchCard(article)}
                          />
                        ))}
                      </div>
                      {searchVisibleCount < searchPageResults.length && (
                        <div ref={searchSentinelRef} className="flex items-center justify-center py-6 text-xs text-muted-foreground gap-2">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                          <span>Loading more verified results...</span>
                        </div>
                      )}
                    </>
                  ) : (
                    !liveSearching && (
                      <div className="glass-card rounded-2xl p-8 text-center text-sm text-muted-foreground">
                        No verified results matched &ldquo;{searchSubmittedQuery}&rdquo;. Try another search term.
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          </div>
        )}

      </div>
      <NewsAveriaChatDock activeArticleContext={activeArticleContext} />
    </Layout>
  );
}

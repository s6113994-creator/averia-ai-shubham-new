import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Existing fallback NewsAPI keys already configured in `supabase/functions/_shared/keyManager.ts`
 * and `supabase/migrations/20261120010000_create_gemini_api_keys.sql`.
 */
const EXISTING_NEWS_API_KEYS = [
  '2a2c607411b2488f9b5bab17af6a8ea5',
  '59ae1b46bd4046a0ade43d48c5e4417e',
  'a4e70f9af3a34627ab3f90d9aa36d811',
  '30a4ac64313f4acd8926dd1857c2fedf',
];

export interface PipelineKeys {
  supabaseUrl: string;
  supabaseServiceKey: string;
  youtubeApiKey: string;
  youtubeApiKeys: string[];
  newsApiKeys: string[];
  geminiKeys: string[];
  googleSearchApiKey: string;
  cronSecret: string;
  extraYtChannelIds: string[];
}

/**
 * Strips whitespace and accidental surrounding single/double quotes from env vars.
 */
export function cleanEnvValue(raw: string | undefined | null): string {
  if (!raw) return '';
  let s = String(raw).trim();
  while (
    (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
    (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
  ) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function addUnique(target: string[], seen: Set<string>, raw: string | undefined | null, minLen = 8) {
  const clean = cleanEnvValue(raw);
  if (clean.length >= minLen && !seen.has(clean)) {
    seen.add(clean);
    target.push(clean);
  }
}

export function getAdminSupabaseClient(): SupabaseClient | null {
  const url = cleanEnvValue(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const serviceKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Auto-detects and loads all existing env keys and Supabase key pools
 * (`youtube_api_keys`, `news_api_keys`, `gemini_api_keys`) without duplicating secrets.
 */
export async function loadPipelineKeys(supabase: SupabaseClient | null): Promise<PipelineKeys> {
  const env = process.env;

  const supabaseUrl = cleanEnvValue(env.SUPABASE_URL || env.VITE_SUPABASE_URL);
  const supabaseServiceKey = cleanEnvValue(env.SUPABASE_SERVICE_ROLE_KEY);
  const cronSecret = cleanEnvValue(env.CRON_SECRET);
  const googleSearchApiKey = cleanEnvValue(env.GOOGLE_SEARCH_API_KEY);

  // Base 1: YouTube API Keys (env + Supabase `youtube_api_keys` table)
  const youtubeApiKeys: string[] = [];
  const seenYt = new Set<string>();

  addUnique(youtubeApiKeys, seenYt, env.YOUTUBE_API_KEY);
  addUnique(youtubeApiKeys, seenYt, env.VITE_YOUTUBE_API_KEY);
  for (let i = 1; i <= 10; i++) {
    addUnique(youtubeApiKeys, seenYt, env[`YOUTUBE_API_KEY_${i}`]);
    addUnique(youtubeApiKeys, seenYt, env[`VITE_YOUTUBE_API_KEY_${i}`]);
  }
  const ytList = cleanEnvValue(env.YOUTUBE_API_KEYS);
  if (ytList) {
    for (const k of ytList.split(',')) addUnique(youtubeApiKeys, seenYt, k);
  }

  if (supabase) {
    try {
      const { data } = await supabase
        .from('youtube_api_keys')
        .select('api_key')
        .eq('is_active', true)
        .order('error_count', { ascending: true })
        .order('last_used_at', { ascending: true, nullsFirst: true });
      if (Array.isArray(data)) {
        for (const row of data) addUnique(youtubeApiKeys, seenYt, row.api_key);
      }
    } catch {
      // ignore optional DB lookup error
    }
  }

  const youtubeApiKey = youtubeApiKeys[0] || '';

  // Base 3: NewsAPI Keys (env + Supabase `news_api_keys` table + existing repo fallback pool)
  const newsApiKeys: string[] = [];
  const seenNews = new Set<string>();

  for (let i = 1; i <= 10; i++) {
    addUnique(newsApiKeys, seenNews, env[`NEWS_API_KEY_${i}`]);
    addUnique(newsApiKeys, seenNews, env[`VITE_NEWS_API_KEY_${i}`]);
  }
  addUnique(newsApiKeys, seenNews, env.NEWS_API_KEY);
  addUnique(newsApiKeys, seenNews, env.VITE_NEWS_API_KEY);
  const newsList = cleanEnvValue(env.NEWS_API_KEYS);
  if (newsList) {
    for (const k of newsList.split(',')) addUnique(newsApiKeys, seenNews, k);
  }

  if (supabase) {
    try {
      const { data } = await supabase
        .from('news_api_keys')
        .select('api_key')
        .eq('is_active', true)
        .order('error_count', { ascending: true })
        .order('last_used_at', { ascending: true, nullsFirst: true });
      if (Array.isArray(data)) {
        for (const row of data) addUnique(newsApiKeys, seenNews, row.api_key);
      }
    } catch {
      // ignore optional DB lookup error
    }
  }

  for (const fallbackKey of EXISTING_NEWS_API_KEYS) {
    addUnique(newsApiKeys, seenNews, fallbackKey);
  }

  // 10 Gemini Keys (Supabase `gemini_api_keys` table + all standard env naming patterns)
  const geminiKeys: string[] = [];
  const seenGemini = new Set<string>();

  if (supabase) {
    try {
      const { data } = await supabase
        .from('gemini_api_keys')
        .select('api_key')
        .eq('is_active', true)
        .order('error_count', { ascending: true })
        .order('last_used_at', { ascending: true, nullsFirst: true })
        .limit(30);
      if (Array.isArray(data)) {
        for (const row of data) addUnique(geminiKeys, seenGemini, row.api_key, 20);
      }
    } catch {
      // ignore optional DB lookup error
    }
  }

  for (let i = 1; i <= 10; i++) {
    addUnique(geminiKeys, seenGemini, env[`GEMINI_API_KEY_${i}`], 20);
    addUnique(geminiKeys, seenGemini, env[`GEMINI_KEY_${i}`], 20);
    addUnique(geminiKeys, seenGemini, env[`VITE_GEMINI_API_KEY_${i}`], 20);
    addUnique(geminiKeys, seenGemini, env[`VITE_GEMINI_KEY_${i}`], 20);
  }
  addUnique(geminiKeys, seenGemini, env.GEMINI_API_KEY, 20);
  addUnique(geminiKeys, seenGemini, env.VITE_GEMINI_API_KEY, 20);
  addUnique(geminiKeys, seenGemini, env.VITE_GEMINI_KEY, 20);

  for (const listVar of [cleanEnvValue(env.GEMINI_API_KEYS), cleanEnvValue(env.VITE_GEMINI_API_KEYS)]) {
    if (listVar) {
      for (const k of listVar.split(',')) addUnique(geminiKeys, seenGemini, k, 20);
    }
  }

  const lovable = cleanEnvValue(env.LOVABLE_API_KEY);
  if (lovable && !seenGemini.has(`lovable:${lovable}`)) {
    geminiKeys.push(`lovable:${lovable}`);
  }

  // Extra optional YouTube channel IDs for Base 2 RSS
  const extraYtChannelIds = cleanEnvValue(env.EXTRA_YT_CHANNEL_IDS)
    .split(/[\s,;]+/)
    .map((id) => id.trim())
    .filter((id) => /^UC[A-Za-z0-9_-]{20,}$/.test(id));

  return {
    supabaseUrl,
    supabaseServiceKey,
    youtubeApiKey,
    youtubeApiKeys,
    newsApiKeys,
    geminiKeys,
    googleSearchApiKey,
    cronSecret,
    extraYtChannelIds,
  };
}

import { getAdminSupabaseClient, loadPipelineKeys } from './envKeys.js';
import { runThreeBaseIngestion } from './ingestBases.js';
import type {
  DailySyncOptions,
  DailySyncReport,
  NewsCategoryBucket,
  NewsMediaType,
  VerifiedNewsItem,
} from './types.js';
import { verifyCandidatesWithGenesis10 } from './verificationEngine.js';

export async function upsertVerifiedNewsItems(
  items: VerifiedNewsItem[]
): Promise<{ upsertedCount: number; error: string | null }> {
  if (items.length === 0) return { upsertedCount: 0, error: null };

  const supabase = getAdminSupabaseClient();
  if (!supabase) {
    return {
      upsertedCount: 0,
      error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY for Supabase upsert.',
    };
  }

  let totalUpserted = 0;
  const CHUNK_SIZE = 100;

  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE);
    const { data, error } = await supabase
      .from('news_items')
      .upsert(chunk as any, { onConflict: 'source_url' })
      .select('id');

    if (error) {
      return { upsertedCount: totalUpserted, error: error.message };
    }
    totalUpserted += Array.isArray(data) ? data.length : chunk.length;
  }

  return { upsertedCount: totalUpserted, error: null };
}

export async function runDailyNewsSync(options: DailySyncOptions = {}): Promise<DailySyncReport> {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  // Keep total execution inside Vercel Hobby 60s limit (42s budget -> HTTP 200 guaranteed)
  const serverlessBudgetMs = 42_000;
  const supabase = getAdminSupabaseClient();
  const keys = await loadPipelineKeys(supabase);

  const { candidates, counts, errors } = await runThreeBaseIngestion(keys, {
    targetTotal: options.targetTotal ?? 400,
    bases: options.bases,
  });

  const elapsedMs = Date.now() - startMs;
  const remainingVerificationBudgetMs = Math.max(4_000, serverlessBudgetMs - elapsedMs - 2_000);

  const verifiedItems = await verifyCandidatesWithGenesis10(candidates, keys, {
    skipAi: options.skipAi,
    maxAiItemsPerRun: options.maxAiItemsPerRun,
    timeBudgetMs: remainingVerificationBudgetMs,
  });

  let upsertedCount = 0;
  if (!options.dryRun) {
    const upsertRes = await upsertVerifiedNewsItems(verifiedItems);
    upsertedCount = upsertRes.upsertedCount;
    if (upsertRes.error) {
      errors.push(`Supabase upsert error: ${upsertRes.error}`);
    }
  }

  const ingestedByMediaType: Record<NewsMediaType, number> = {
    long_video: 0,
    short_video: 0,
    image: 0,
    text: 0,
  };
  for (const c of candidates) ingestedByMediaType[c.mediaType]++;

  const verifiedByCategory: Record<NewsCategoryBucket, number> = {
    verified: 0,
    debunked: 0,
    ai: 0,
  };
  const verifiedByMediaType: Record<NewsMediaType, number> = {
    long_video: 0,
    short_video: 0,
    image: 0,
    text: 0,
  };
  for (const item of verifiedItems) {
    verifiedByCategory[item.category]++;
    verifiedByMediaType[item.media_type]++;
  }

  return {
    ok: errors.length === 0 || upsertedCount > 0 || Boolean(options.dryRun),
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - startMs,
    ingested: {
      total: candidates.length,
      youtubeApi: counts.youtubeApi,
      youtubeRss: counts.youtubeRss,
      newsApi: counts.newsApi,
      byMediaType: ingestedByMediaType,
    },
    verified: {
      total: verifiedItems.length,
      byCategory: verifiedByCategory,
      byMediaType: verifiedByMediaType,
    },
    upsertedCount,
    keysDetected: {
      youtube: keys.youtubeApiKeys.length || (keys.youtubeApiKey ? 1 : 0),
      newsApi: keys.newsApiKeys.length,
      gemini: keys.geminiKeys.length,
    },
    dryRun: Boolean(options.dryRun),
    errors,
  };
}

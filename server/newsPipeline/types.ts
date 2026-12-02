export type NewsCategoryBucket = 'verified' | 'debunked' | 'ai';

export type NewsMediaType = 'long_video' | 'short_video' | 'image' | 'text';

export type IngestionBase = 'youtube_api' | 'youtube_rss' | 'newsapi';

export interface RawNewsCandidate {
  sourceUrl: string;
  title: string;
  description: string | null;
  content: string | null;
  imageUrl: string | null;
  videoId?: string | null;
  videoUrl?: string | null;
  sourceName: string;
  author: string | null;
  topic: string;
  mediaType: NewsMediaType;
  ingestionBase: IngestionBase;
  publishedAt: string;
  /** Optional channel/query hint indicating likely AI-focused or AI-generated origin */
  aiHint?: boolean;
  /** Optional query hint indicating fact-check / debunked candidate */
  debunkHint?: boolean;
  /** Optional YouTube channel ID for provenance checks */
  channelId?: string;
}

export interface SubagentAuditNote {
  ruleId: number;
  ruleName: string;
  subagent: string;
  passed: boolean;
  score: number;
  summary: string;
}

export interface VerificationMetadata {
  engine: 'genesis-10-subagent';
  rulesEvaluated: number;
  subagentsUsed: number;
  aiGeneratedMedia: boolean;
  aiFocusedContent: boolean;
  syntheticVoiceDetected: boolean | null;
  networkReachable: boolean;
  networkStatus: number | null;
  canonicalUrl: string | null;
  captionsAvailable: boolean | null;
  corroborationSources: string[];
  subagentNotes: SubagentAuditNote[];
  verifiedAt: string;
}

export interface VerifiedNewsItem {
  source_url: string;
  title: string;
  description: string | null;
  content: string | null;
  image_url: string | null;
  video_id: string | null;
  video_url: string | null;
  source_name: string;
  author: string | null;
  category: NewsCategoryBucket;
  topic: string | null;
  media_type: NewsMediaType;
  confidence_score: number;
  evidence_summary: string;
  verification_metadata: VerificationMetadata;
  ingestion_base: IngestionBase;
  published_at: string;
}

export interface DailySyncOptions {
  targetTotal?: number;
  skipAi?: boolean;
  dryRun?: boolean;
  maxAiItemsPerRun?: number;
  bases?: IngestionBase[];
}

export interface DailySyncReport {
  ok: boolean;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  ingested: {
    total: number;
    youtubeApi: number;
    youtubeRss: number;
    newsApi: number;
    byMediaType: Record<NewsMediaType, number>;
  };
  verified: {
    total: number;
    byCategory: Record<NewsCategoryBucket, number>;
    byMediaType: Record<NewsMediaType, number>;
  };
  upsertedCount: number;
  keysDetected: {
    youtube: number;
    newsApi: number;
    gemini: number;
  };
  dryRun: boolean;
  errors: string[];
}

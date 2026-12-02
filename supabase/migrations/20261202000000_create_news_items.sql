-- ============================================================================
-- Permanent Verified, Debunked, and AI-Only News Storage (`public.news_items`)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.news_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_url TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT,
    content TEXT,
    image_url TEXT,
    video_id TEXT,
    video_url TEXT,
    source_name TEXT NOT NULL DEFAULT 'Unknown',
    author TEXT,
    category TEXT NOT NULL CHECK (category IN ('verified', 'debunked', 'ai')),
    topic TEXT,
    media_type TEXT NOT NULL CHECK (media_type IN ('long_video', 'short_video', 'image', 'text')),
    confidence_score INTEGER NOT NULL DEFAULT 85 CHECK (confidence_score >= 0 AND confidence_score <= 100),
    evidence_summary TEXT,
    verification_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    ingestion_base TEXT,
    published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Core feed & lookup indexes
CREATE INDEX IF NOT EXISTS idx_news_items_category
    ON public.news_items (category);

CREATE INDEX IF NOT EXISTS idx_news_items_media_type
    ON public.news_items (media_type);

CREATE INDEX IF NOT EXISTS idx_news_items_published_at
    ON public.news_items (published_at DESC);

CREATE INDEX IF NOT EXISTS idx_news_items_created_at
    ON public.news_items (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_news_items_category_media_published
    ON public.news_items (category, media_type, published_at DESC);

-- Full-text search index for fast quota-free Supabase search
CREATE INDEX IF NOT EXISTS idx_news_items_fts
    ON public.news_items
    USING GIN (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(description, '') || ' ' || coalesce(source_name, '')));

-- Keep updated_at current on upsert/update
CREATE OR REPLACE FUNCTION public.touch_news_items_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_news_items_updated_at ON public.news_items;
CREATE TRIGGER trg_news_items_updated_at
    BEFORE UPDATE ON public.news_items
    FOR EACH ROW
    EXECUTE FUNCTION public.touch_news_items_updated_at();

-- Row Level Security: public read, service-role write
ALTER TABLE public.news_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read access to news_items" ON public.news_items;
CREATE POLICY "Public read access to news_items"
    ON public.news_items
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "Service role full access to news_items" ON public.news_items;
CREATE POLICY "Service role full access to news_items"
    ON public.news_items
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

GRANT SELECT ON public.news_items TO anon, authenticated;
GRANT ALL ON public.news_items TO service_role;

-- Dedicated table for user-uploaded news verified by the 10-rule Genesis pipeline
CREATE TABLE IF NOT EXISTS public.user_data (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  media_type text NOT NULL CHECK (media_type IN ('long_video', 'short_video', 'image', 'text')),
  title text NOT NULL,
  summary text NOT NULL,
  media_url text,
  source_url text,
  source_name text DEFAULT 'Averia Creator',
  category text NOT NULL DEFAULT 'non_ai' CHECK (category IN ('non_ai', 'ai')),
  confidence_score integer NOT NULL DEFAULT 85 CHECK (confidence_score >= 0 AND confidence_score <= 100),
  evidence_summary text,
  verification_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_data_user_created
  ON public.user_data (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_data_category_media_created
  ON public.user_data (category, media_type, created_at DESC);

ALTER TABLE public.user_data ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read verified user_data" ON public.user_data;
CREATE POLICY "Public read verified user_data"
  ON public.user_data
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Authenticated users insert own user_data" ON public.user_data;
CREATE POLICY "Authenticated users insert own user_data"
  ON public.user_data
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users update own user_data" ON public.user_data;
CREATE POLICY "Users update own user_data"
  ON public.user_data
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete own user_data" ON public.user_data;
CREATE POLICY "Users delete own user_data"
  ON public.user_data
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role manage user_data" ON public.user_data;
CREATE POLICY "Service role manage user_data"
  ON public.user_data
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

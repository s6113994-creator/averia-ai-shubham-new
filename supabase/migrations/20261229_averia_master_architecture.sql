-- =============================================================================
-- AVERIA AI — MASTER UNIFIED PER-USER ARCHITECTURE, SECURITY & NOTIFICATIONS
-- Migration: 20261229_averia_master_architecture.sql
-- Idempotent & backward-compatible with existing production schema.
-- =============================================================================

-- Ensure pgcrypto/uuid generation is available
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Helper: updated_at trigger function
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- Helper: generate unique immutable AV-XXXXXXXX identifier
CREATE OR REPLACE FUNCTION public.generate_averia_id()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  chars CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  candidate TEXT;
  i INT;
  exists_flag BOOLEAN;
BEGIN
  LOOP
    candidate := 'AV-';
    FOR i IN 1..8 LOOP
      candidate := candidate || substr(chars, 1 + floor(random() * length(chars))::int, 1);
    END LOOP;
    SELECT EXISTS (SELECT 1 FROM public.profiles WHERE averia_id = candidate) INTO exists_flag;
    IF NOT exists_flag THEN
      RETURN candidate;
    END IF;
  END LOOP;
END;
$$;

-- =============================================================================
-- 1. PROFILES (Master User Anchor)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  full_name TEXT,
  display_name TEXT,
  username TEXT UNIQUE,
  averia_id TEXT UNIQUE NOT NULL DEFAULT public.generate_averia_id(),
  avatar_url TEXT,
  bio TEXT,
  is_pro BOOLEAN DEFAULT false,
  trust_score INT DEFAULT 100,
  online_status TEXT DEFAULT 'offline',
  last_seen TIMESTAMPTZ DEFAULT now(),
  privacy_settings JSONB DEFAULT '{}'::jsonb,
  notification_settings JSONB DEFAULT '{}'::jsonb,
  ai_preferences JSONB DEFAULT '{}'::jsonb,
  media_settings JSONB DEFAULT '{}'::jsonb,
  push_subscription JSONB,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Safe additive migrations for existing profiles table
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS full_name TEXT,
  ADD COLUMN IF NOT EXISTS display_name TEXT,
  ADD COLUMN IF NOT EXISTS username TEXT,
  ADD COLUMN IF NOT EXISTS averia_id TEXT,
  ADD COLUMN IF NOT EXISTS avatar_url TEXT,
  ADD COLUMN IF NOT EXISTS bio TEXT,
  ADD COLUMN IF NOT EXISTS is_pro BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS trust_score INT DEFAULT 100,
  ADD COLUMN IF NOT EXISTS online_status TEXT DEFAULT 'offline',
  ADD COLUMN IF NOT EXISTS last_seen TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS privacy_settings JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS notification_settings JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS ai_preferences JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS media_settings JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

-- Backfill missing averia_id safely
UPDATE public.profiles
SET averia_id = public.generate_averia_id()
WHERE averia_id IS NULL OR averia_id = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_averia_id_unique ON public.profiles(averia_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username_unique ON public.profiles(lower(username)) WHERE username IS NOT NULL AND username <> '';
CREATE INDEX IF NOT EXISTS idx_profiles_online_status ON public.profiles(online_status, last_seen DESC);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Prevent mutation of immutable averia_id once set
CREATE OR REPLACE FUNCTION public.protect_immutable_averia_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.averia_id IS NOT NULL AND OLD.averia_id <> '' AND NEW.averia_id IS DISTINCT FROM OLD.averia_id THEN
    NEW.averia_id := OLD.averia_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_averia_id ON public.profiles;
CREATE TRIGGER trg_protect_averia_id
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_immutable_averia_id();

-- Auto-create profile row on auth.users signup
CREATE OR REPLACE FUNCTION public.handle_new_user_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  default_name TEXT;
  default_av_id TEXT;
BEGIN
  default_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    split_part(COALESCE(NEW.email, 'agent'), '@', 1)
  );
  default_av_id := public.generate_averia_id();

  INSERT INTO public.profiles (
    user_id, email, full_name, display_name, averia_id, avatar_url,
    is_pro, trust_score, online_status, last_seen,
    privacy_settings, notification_settings, ai_preferences, media_settings
  )
  VALUES (
    NEW.id,
    NEW.email,
    default_name,
    default_name,
    default_av_id,
    NEW.raw_user_meta_data->>'avatar_url',
    false,
    100,
    'online',
    now(),
    jsonb_build_object(
      'find_by_averia_id', 'everyone',
      'who_can_message', 'requests',
      'who_can_call', 'contacts',
      'show_last_seen', true,
      'read_receipts', true,
      'ghost_mode', false
    ),
    jsonb_build_object(
      'direct_messages', true,
      'calls', true,
      'fact_checks', true,
      'payments', true,
      'breaking_news', true,
      'quiet_hours', false,
      'quiet_start', '22:00',
      'quiet_end', '07:00'
    ),
    jsonb_build_object(
      'default_model', 'averia-pro',
      'tone', 'balanced',
      'language', 'en',
      'memory_enabled', true
    ),
    jsonb_build_object(
      'hd_uploads', true,
      'auto_download_media', 'wifi',
      'default_mic', '',
      'default_camera', ''
    )
  )
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_profile();

-- =============================================================================
-- 2. USER CHAT, CALLING & VAULT TABLES
-- =============================================================================

-- chat_contacts
CREATE TABLE IF NOT EXISTS public.chat_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  contact_id UUID,
  contact_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  environment_context TEXT NOT NULL DEFAULT 'personal',
  status TEXT NOT NULL DEFAULT 'accepted' CHECK (status IN ('pending', 'accepted', 'blocked')),
  nickname TEXT,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  pinned BOOLEAN NOT NULL DEFAULT false,
  muted BOOLEAN NOT NULL DEFAULT false,
  archived BOOLEAN NOT NULL DEFAULT false,
  guard BOOLEAN NOT NULL DEFAULT false,
  disappear_seconds INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.chat_contacts
  ADD COLUMN IF NOT EXISTS contact_user_id UUID,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'accepted',
  ADD COLUMN IF NOT EXISTS nickname TEXT,
  ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS muted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS guard BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS disappear_seconds INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_chat_contacts_owner ON public.chat_contacts(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_contacts_contact_user ON public.chat_contacts(contact_user_id);

-- user_personal_chats
CREATE TABLE IF NOT EXISTS public.user_personal_chats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id TEXT,
  sender_id UUID NOT NULL,
  receiver_id UUID NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'text',
  message_type TEXT NOT NULL DEFAULT 'text',
  media_url TEXT,
  attachment_url TEXT,
  attachment_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  reply_to UUID,
  reply_to_id UUID,
  is_vault BOOLEAN NOT NULL DEFAULT false,
  is_pinned BOOLEAN NOT NULL DEFAULT false,
  read BOOLEAN NOT NULL DEFAULT false,
  is_read BOOLEAN NOT NULL DEFAULT false,
  is_edited BOOLEAN NOT NULL DEFAULT false,
  edit_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  self_destruct BOOLEAN NOT NULL DEFAULT false,
  viewed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  fact_check_result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_personal_chats
  ADD COLUMN IF NOT EXISTS thread_id TEXT,
  ADD COLUMN IF NOT EXISTS message_type TEXT NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS attachment_url TEXT,
  ADD COLUMN IF NOT EXISTS attachment_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS reply_to_id UUID,
  ADD COLUMN IF NOT EXISTS is_vault BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_edited BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS edit_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS fact_check_result JSONB;

CREATE INDEX IF NOT EXISTS idx_upc_thread_created ON public.user_personal_chats(thread_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_upc_sender_created ON public.user_personal_chats(sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_upc_receiver_created ON public.user_personal_chats(receiver_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_upc_expires_at ON public.user_personal_chats(expires_at) WHERE expires_at IS NOT NULL;

-- chat_bookmarks
CREATE TABLE IF NOT EXISTS public.chat_bookmarks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  peer_id UUID,
  thread_id TEXT,
  environment_context TEXT NOT NULL DEFAULT 'personal',
  message_id UUID,
  label TEXT NOT NULL DEFAULT '',
  note TEXT,
  content TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.chat_bookmarks
  ADD COLUMN IF NOT EXISTS thread_id TEXT,
  ADD COLUMN IF NOT EXISTS note TEXT;

CREATE INDEX IF NOT EXISTS idx_chat_bookmarks_user ON public.chat_bookmarks(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_bookmarks_thread ON public.chat_bookmarks(thread_id);

-- vault_items
CREATE TABLE IF NOT EXISTS public.vault_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  environment_context TEXT NOT NULL DEFAULT 'personal',
  title TEXT NOT NULL DEFAULT 'Untitled',
  content TEXT,
  encrypted_payload TEXT,
  kind TEXT NOT NULL DEFAULT 'note',
  item_type TEXT NOT NULL DEFAULT 'note',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.vault_items
  ADD COLUMN IF NOT EXISTS encrypted_payload TEXT,
  ADD COLUMN IF NOT EXISTS item_type TEXT NOT NULL DEFAULT 'note';

CREATE INDEX IF NOT EXISTS idx_vault_items_user ON public.vault_items(user_id, created_at DESC);

-- call_sessions (Real WebRTC Signaling)
CREATE TABLE IF NOT EXISTS public.call_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id TEXT NOT NULL,
  caller_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  callee_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  call_type TEXT NOT NULL CHECK (call_type IN ('audio', 'video')),
  status TEXT NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing', 'active', 'ended', 'declined', 'missed')),
  offer JSONB,
  answer JSONB,
  ice_candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
  started_at TIMESTAMPTZ DEFAULT now(),
  ended_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_call_sessions_thread ON public.call_sessions(thread_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_sessions_caller ON public.call_sessions(caller_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_sessions_callee ON public.call_sessions(callee_id, started_at DESC);

-- blocked_users
CREATE TABLE IF NOT EXISTS public.blocked_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (blocker_id, blocked_user_id)
);

CREATE INDEX IF NOT EXISTS idx_blocked_users_blocker ON public.blocked_users(blocker_id, created_at DESC);

-- user_devices
CREATE TABLE IF NOT EXISTS public.user_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_name TEXT NOT NULL,
  browser TEXT,
  os TEXT,
  last_active TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_current BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_devices_user ON public.user_devices(user_id, last_active DESC);

-- joint_accounts
CREATE TABLE IF NOT EXISTS public.joint_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a UUID,
  user_b UUID,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.joint_accounts
  ADD COLUMN IF NOT EXISTS user_a UUID,
  ADD COLUMN IF NOT EXISTS user_b UUID,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending';

-- =============================================================================
-- 3. REAL NOTIFICATIONS, ACTIVITY LEDGER & PAYMENT REQUESTS
-- =============================================================================

-- notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'system',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  action_url TEXT,
  read BOOLEAN NOT NULL DEFAULT false,
  is_read BOOLEAN NOT NULL DEFAULT false,
  data JSONB,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS action_url TEXT,
  ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON public.notifications(user_id, created_at DESC);

-- Keep read & is_read in sync for seamless compatibility
CREATE OR REPLACE FUNCTION public.sync_notification_read_flags()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_read IS TRUE OR NEW.read IS TRUE THEN
      NEW.read := true;
      NEW.is_read := true;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.is_read IS DISTINCT FROM OLD.is_read THEN
      NEW.read := NEW.is_read;
    ELSIF NEW.read IS DISTINCT FROM OLD.read THEN
      NEW.is_read := NEW.read;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_notification_read ON public.notifications;
CREATE TRIGGER trg_sync_notification_read
  BEFORE INSERT OR UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.sync_notification_read_flags();

-- user_activity_ledger
CREATE TABLE IF NOT EXISTS public.user_activity_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  averia_id TEXT,
  category TEXT NOT NULL CHECK (category IN ('chat', 'call', 'scan', 'upload', 'trade', 'ai_build', 'security', 'payment')),
  action TEXT NOT NULL,
  summary TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_ledger_user_created ON public.user_activity_ledger(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_ledger_averia_id ON public.user_activity_ledger(averia_id);

-- payment_requests (compatible with existing enum/text schema)
CREATE TABLE IF NOT EXISTS public.payment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  averia_id TEXT,
  plan TEXT DEFAULT 'pro',
  amount NUMERIC(10,2) DEFAULT 499.00,
  amount_inr NUMERIC(10,2) DEFAULT 499.00,
  utr_number TEXT NOT NULL UNIQUE,
  screenshot_url TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  ai_verification_result JSONB,
  admin_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  approved_by UUID
);

ALTER TABLE public.payment_requests
  ADD COLUMN IF NOT EXISTS averia_id TEXT,
  ADD COLUMN IF NOT EXISTS plan TEXT DEFAULT 'pro',
  ADD COLUMN IF NOT EXISTS amount_inr NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_payment_requests_user_created ON public.payment_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_requests_averia_id ON public.payment_requests(averia_id);

-- =============================================================================
-- 4. STRICT ZERO-TRUST ROW-LEVEL SECURITY (RLS)
-- =============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_personal_chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vault_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.joint_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_activity_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_requests ENABLE ROW LEVEL SECURITY;

-- profiles: strict self-read/update (public discovery goes through safe RPC below)
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
CREATE POLICY "Users can view own profile"
  ON public.profiles FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- user_personal_chats: strictly sender or receiver
DROP POLICY IF EXISTS "personal chat participants read" ON public.user_personal_chats;
CREATE POLICY "personal chat participants read"
  ON public.user_personal_chats FOR SELECT TO authenticated
  USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

DROP POLICY IF EXISTS "personal chat send" ON public.user_personal_chats;
CREATE POLICY "personal chat send"
  ON public.user_personal_chats FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = sender_id);

DROP POLICY IF EXISTS "personal chat update" ON public.user_personal_chats;
CREATE POLICY "personal chat update"
  ON public.user_personal_chats FOR UPDATE TO authenticated
  USING (auth.uid() = sender_id OR auth.uid() = receiver_id)
  WITH CHECK (auth.uid() = sender_id OR auth.uid() = receiver_id);

DROP POLICY IF EXISTS "personal chat delete own" ON public.user_personal_chats;
CREATE POLICY "personal chat delete own"
  ON public.user_personal_chats FOR DELETE TO authenticated
  USING (auth.uid() = sender_id);

-- call_sessions: strictly caller or callee
DROP POLICY IF EXISTS "call participants read" ON public.call_sessions;
CREATE POLICY "call participants read"
  ON public.call_sessions FOR SELECT TO authenticated
  USING (auth.uid() = caller_id OR auth.uid() = callee_id);

DROP POLICY IF EXISTS "caller inserts call" ON public.call_sessions;
CREATE POLICY "caller inserts call"
  ON public.call_sessions FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = caller_id);

DROP POLICY IF EXISTS "call participants update" ON public.call_sessions;
CREATE POLICY "call participants update"
  ON public.call_sessions FOR UPDATE TO authenticated
  USING (auth.uid() = caller_id OR auth.uid() = callee_id)
  WITH CHECK (auth.uid() = caller_id OR auth.uid() = callee_id);

DROP POLICY IF EXISTS "call participants delete" ON public.call_sessions;
CREATE POLICY "call participants delete"
  ON public.call_sessions FOR DELETE TO authenticated
  USING (auth.uid() = caller_id OR auth.uid() = callee_id);

-- vault_items
DROP POLICY IF EXISTS "vault own all" ON public.vault_items;
CREATE POLICY "vault own all"
  ON public.vault_items FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- notifications
DROP POLICY IF EXISTS "Users can view their own notifications" ON public.notifications;
CREATE POLICY "Users can view their own notifications"
  ON public.notifications FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own notifications" ON public.notifications;
CREATE POLICY "Users can update their own notifications"
  ON public.notifications FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own or admin notifications" ON public.notifications;
CREATE POLICY "Users can insert own or admin notifications"
  ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    OR (auth.jwt() ->> 'email') = 's6113994@gmail.com'
    OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'admin')
  );

DROP POLICY IF EXISTS "Users can delete own notifications" ON public.notifications;
CREATE POLICY "Users can delete own notifications"
  ON public.notifications FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- user_devices
DROP POLICY IF EXISTS "devices own all" ON public.user_devices;
CREATE POLICY "devices own all"
  ON public.user_devices FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- blocked_users
DROP POLICY IF EXISTS "blocked own all" ON public.blocked_users;
CREATE POLICY "blocked own all"
  ON public.blocked_users FOR ALL TO authenticated
  USING (auth.uid() = blocker_id)
  WITH CHECK (auth.uid() = blocker_id);

-- user_activity_ledger
DROP POLICY IF EXISTS "ledger own read" ON public.user_activity_ledger;
CREATE POLICY "ledger own read"
  ON public.user_activity_ledger FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "ledger own insert" ON public.user_activity_ledger;
CREATE POLICY "ledger own insert"
  ON public.user_activity_ledger FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- =============================================================================
-- 5. SAFE PUBLIC USER LOOKUP RPC (ZERO EMAIL LEAK)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.search_user_by_averia_id_or_username(query TEXT)
RETURNS TABLE (
  user_id UUID,
  display_name TEXT,
  full_name TEXT,
  username TEXT,
  averia_id TEXT,
  avatar_url TEXT,
  online_status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  clean TEXT := trim(COALESCE(query, ''));
  norm_handle TEXT := ltrim(lower(clean), '@');
  norm_av TEXT := CASE
    WHEN upper(clean) LIKE 'AV-%' THEN upper(clean)
    ELSE 'AV-' || upper(clean)
  END;
BEGIN
  IF clean = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.user_id,
    p.display_name,
    p.full_name,
    p.username,
    p.averia_id,
    p.avatar_url,
    p.online_status
  FROM public.profiles p
  WHERE p.user_id <> auth.uid()
    AND (
      p.averia_id ILIKE norm_av || '%'
      OR (p.username IS NOT NULL AND lower(p.username) LIKE norm_handle || '%')
      OR (p.display_name IS NOT NULL AND p.display_name ILIKE '%' || clean || '%')
      OR (p.full_name IS NOT NULL AND p.full_name ILIKE '%' || clean || '%')
    )
  ORDER BY
    CASE WHEN upper(p.averia_id) = upper(clean) OR upper(p.averia_id) = norm_av THEN 0 ELSE 1 END,
    p.last_seen DESC NULLS LAST
  LIMIT 15;
END;
$$;

GRANT EXECUTE ON FUNCTION public.search_user_by_averia_id_or_username(TEXT) TO authenticated;

-- Safe batch lookup of public profile fields (NEVER leaks email)
CREATE OR REPLACE FUNCTION public.get_public_profiles(user_ids UUID[])
RETURNS TABLE (
  user_id UUID,
  display_name TEXT,
  full_name TEXT,
  username TEXT,
  averia_id TEXT,
  avatar_url TEXT,
  online_status TEXT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.user_id,
    p.display_name,
    p.full_name,
    p.username,
    p.averia_id,
    p.avatar_url,
    p.online_status
  FROM public.profiles p
  WHERE p.user_id = ANY(user_ids);
$$;

GRANT EXECUTE ON FUNCTION public.get_public_profiles(UUID[]) TO authenticated;

-- =============================================================================
-- 6. ADMIN VAULT ONE-CLICK FULL DOSSIER RPC
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_user_full_dossier(target_averia_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_email TEXT := COALESCE(auth.jwt() ->> 'email', '');
  is_admin_role BOOLEAN := false;
  clean_query TEXT := trim(COALESCE(target_averia_id, ''));
  norm_handle TEXT := ltrim(lower(clean_query), '@');
  target_profile public.profiles%ROWTYPE;
  result JSONB;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'admin'
  ) INTO is_admin_role;

  IF caller_email <> 's6113994@gmail.com' AND NOT is_admin_role THEN
    RAISE EXCEPTION 'Forbidden: Super Admin access required';
  END IF;

  SELECT * INTO target_profile
  FROM public.profiles p
  WHERE upper(p.averia_id) = upper(clean_query)
     OR (p.username IS NOT NULL AND lower(p.username) = norm_handle)
     OR lower(COALESCE(p.email, '')) = lower(clean_query)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false, 'query', clean_query);
  END IF;

  result := jsonb_build_object(
    'found', true,
    'profile', to_jsonb(target_profile),
    'activity_ledger', COALESCE((
      SELECT jsonb_agg(t) FROM (
        SELECT id, category, action, summary, metadata, created_at
        FROM public.user_activity_ledger
        WHERE user_id = target_profile.user_id
        ORDER BY created_at DESC LIMIT 50
      ) t
    ), '[]'::jsonb),
    'recent_chats_count', COALESCE((
      SELECT count(*)::int FROM public.user_personal_chats
      WHERE sender_id = target_profile.user_id OR receiver_id = target_profile.user_id
    ), 0),
    'call_logs', COALESCE((
      SELECT jsonb_agg(t) FROM (
        SELECT id, caller_id, callee_id, call_type, status, started_at, ended_at
        FROM public.call_sessions
        WHERE caller_id = target_profile.user_id OR callee_id = target_profile.user_id
        ORDER BY started_at DESC LIMIT 30
      ) t
    ), '[]'::jsonb),
    'contacts', COALESCE((
      SELECT jsonb_agg(t) FROM (
        SELECT id, contact_id, contact_user_id, status, pinned, muted, archived, created_at
        FROM public.chat_contacts
        WHERE owner_id = target_profile.user_id
        ORDER BY created_at DESC LIMIT 40
      ) t
    ), '[]'::jsonb),
    'uploads', COALESCE((
      SELECT jsonb_agg(t) FROM (
        SELECT id, title, media_type, category, confidence_score, created_at
        FROM public.user_data
        WHERE user_id = target_profile.user_id
        ORDER BY created_at DESC LIMIT 30
      ) t
    ), '[]'::jsonb),
    'scan_history', COALESCE((
      SELECT jsonb_agg(t) FROM (
        SELECT id, content_url, verdict, trust_score, created_at
        FROM public.scan_history
        WHERE user_id = target_profile.user_id
        ORDER BY created_at DESC LIMIT 30
      ) t
    ), '[]'::jsonb),
    'saved_news', COALESCE((
      SELECT jsonb_agg(t) FROM (
        SELECT * FROM public.saved_articles
        WHERE user_id = target_profile.user_id
        ORDER BY created_at DESC LIMIT 30
      ) t
    ), '[]'::jsonb),
    'liked_news', '[]'::jsonb,
    'payment_requests', COALESCE((
      SELECT jsonb_agg(t) FROM (
        SELECT id, amount, utr_number, status, created_at, reviewed_at, approved_at
        FROM public.payment_requests
        WHERE user_id = target_profile.user_id
        ORDER BY created_at DESC LIMIT 20
      ) t
    ), '[]'::jsonb),
    'active_devices', COALESCE((
      SELECT jsonb_agg(t) FROM (
        SELECT id, device_name, browser, os, last_active, is_current
        FROM public.user_devices
        WHERE user_id = target_profile.user_id
        ORDER BY last_active DESC LIMIT 20
      ) t
    ), '[]'::jsonb)
  );

  RETURN result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_user_full_dossier(TEXT) TO authenticated;

-- =============================================================================
-- 7. ENABLE REALTIME REPLICATION (idempotent)
-- =============================================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'call_sessions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.call_sessions;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'user_personal_chats'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.user_personal_chats;
  END IF;
END;
$$;

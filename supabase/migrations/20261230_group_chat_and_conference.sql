-- =============================================================================
-- AVERIA AI — PHASE 2: GROUP CHAT & MULTI-USER CONFERENCE CALLING
-- Idempotent migration (safe to run multiple times).
-- =============================================================================

-- 1. Group-capable chat_threads table
CREATE TABLE IF NOT EXISTS public.chat_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  is_group BOOLEAN NOT NULL DEFAULT false,
  group_name TEXT,
  group_avatar TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.chat_threads
  ADD COLUMN IF NOT EXISTS is_group BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS group_name TEXT,
  ADD COLUMN IF NOT EXISTS group_avatar TEXT,
  ADD COLUMN IF NOT EXISTS created_by UUID;

CREATE INDEX IF NOT EXISTS idx_chat_threads_group ON public.chat_threads(is_group, updated_at DESC);

-- 2. thread_members (roles: admin | member)
CREATE TABLE IF NOT EXISTS public.thread_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES public.chat_threads(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (thread_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_thread_members_thread ON public.thread_members(thread_id);
CREATE INDEX IF NOT EXISTS idx_thread_members_user ON public.thread_members(user_id);

-- 3. Group messages table (clean isolation alongside user_personal_chats)
CREATE TABLE IF NOT EXISTS public.group_chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES public.chat_threads(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'text',
  media_url TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  reply_to UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_group_chat_msgs_thread ON public.group_chat_messages(thread_id, created_at ASC);

-- 4. call_participants for multi-user conference calls
CREATE TABLE IF NOT EXISTS public.call_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.call_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing', 'joined', 'declined', 'left')),
  is_muted BOOLEAN NOT NULL DEFAULT false,
  joined_at TIMESTAMPTZ,
  left_at TIMESTAMPTZ,
  UNIQUE (session_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_call_participants_session ON public.call_participants(session_id);
CREATE INDEX IF NOT EXISTS idx_call_participants_user ON public.call_participants(user_id);

-- 5. Enable Row-Level Security
ALTER TABLE public.chat_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.thread_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_participants ENABLE ROW LEVEL SECURITY;

-- Policies: chat_threads
DROP POLICY IF EXISTS "members read chat_threads" ON public.chat_threads;
CREATE POLICY "members read chat_threads" ON public.chat_threads
  FOR SELECT TO authenticated
  USING (
    created_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.thread_members tm WHERE tm.thread_id = chat_threads.id AND tm.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "users create chat_threads" ON public.chat_threads;
CREATE POLICY "users create chat_threads" ON public.chat_threads
  FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid());

DROP POLICY IF EXISTS "admins update chat_threads" ON public.chat_threads;
CREATE POLICY "admins update chat_threads" ON public.chat_threads
  FOR UPDATE TO authenticated
  USING (
    created_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.thread_members tm WHERE tm.thread_id = chat_threads.id AND tm.user_id = auth.uid() AND tm.role = 'admin')
  );

-- Policies: thread_members
DROP POLICY IF EXISTS "members read thread_members" ON public.thread_members;
CREATE POLICY "members read thread_members" ON public.thread_members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.thread_members tm WHERE tm.thread_id = thread_members.thread_id AND tm.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "admins insert thread_members" ON public.thread_members;
CREATE POLICY "admins insert thread_members" ON public.thread_members
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.chat_threads ct WHERE ct.id = thread_members.thread_id AND ct.created_by = auth.uid())
    OR EXISTS (SELECT 1 FROM public.thread_members tm WHERE tm.thread_id = thread_members.thread_id AND tm.user_id = auth.uid() AND tm.role = 'admin')
  );

DROP POLICY IF EXISTS "self or admin delete thread_members" ON public.thread_members;
CREATE POLICY "self or admin delete thread_members" ON public.thread_members
  FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.thread_members tm WHERE tm.thread_id = thread_members.thread_id AND tm.user_id = auth.uid() AND tm.role = 'admin')
  );

-- Policies: group_chat_messages
DROP POLICY IF EXISTS "members read group_chat_messages" ON public.group_chat_messages;
CREATE POLICY "members read group_chat_messages" ON public.group_chat_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.thread_members tm WHERE tm.thread_id = group_chat_messages.thread_id AND tm.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "members insert group_chat_messages" ON public.group_chat_messages;
CREATE POLICY "members insert group_chat_messages" ON public.group_chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.thread_members tm WHERE tm.thread_id = group_chat_messages.thread_id AND tm.user_id = auth.uid())
  );

-- Policies: call_participants
DROP POLICY IF EXISTS "authenticated read call_participants" ON public.call_participants;
CREATE POLICY "authenticated read call_participants" ON public.call_participants
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "authenticated upsert call_participants" ON public.call_participants;
CREATE POLICY "authenticated upsert call_participants" ON public.call_participants
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

-- 6. Enable Realtime publication (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'chat_threads') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_threads;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'thread_members') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.thread_members;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'group_chat_messages') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.group_chat_messages;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'call_participants') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.call_participants;
  END IF;
END;
$$;

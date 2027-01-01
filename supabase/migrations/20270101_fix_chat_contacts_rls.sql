-- Fix chat_contacts Row-Level Security (RLS) so authenticated users can
-- SELECT, INSERT, UPDATE, and DELETE their own chat_contacts rows
-- (Pin, Mute, Security Guard, Disappearing Timer, Remove Contact).

ALTER TABLE public.chat_contacts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "chat_contacts_select_own" ON public.chat_contacts;
DROP POLICY IF EXISTS "chat_contacts_insert_own" ON public.chat_contacts;
DROP POLICY IF EXISTS "chat_contacts_update_own" ON public.chat_contacts;
DROP POLICY IF EXISTS "chat_contacts_delete_own" ON public.chat_contacts;
DROP POLICY IF EXISTS "Users manage own chat contacts" ON public.chat_contacts;

CREATE POLICY "chat_contacts_select_own"
  ON public.chat_contacts
  FOR SELECT
  TO authenticated
  USING (auth.uid() = owner_id);

CREATE POLICY "chat_contacts_insert_own"
  ON public.chat_contacts
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "chat_contacts_update_own"
  ON public.chat_contacts
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "chat_contacts_delete_own"
  ON public.chat_contacts
  FOR DELETE
  TO authenticated
  USING (auth.uid() = owner_id);

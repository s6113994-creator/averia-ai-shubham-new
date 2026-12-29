-- =============================================================================
-- AVERIA AI — HIGH-PRIORITY FCM v1 CALL WAKE-UP WEBHOOK TRIGGER
-- Fires `send-call-push` Edge Function whenever a new ringing call is inserted
-- into `public.call_sessions`.
--
-- SETUP IN SUPABASE DASHBOARD (Recommended):
--   1. Deploy the Edge Function:
--        supabase functions deploy send-call-push
--   2. Add your Firebase Admin Service Account JSON secret:
--        supabase secrets set FIREBASE_SERVICE_ACCOUNT='<paste JSON>'
--   3. Go to Database → Webhooks → Create a new hook:
--        - Name: send_call_push_on_insert
--        - Table: public.call_sessions
--        - Events: INSERT
--        - Type: Supabase Edge Function → send-call-push
--
-- OPTIONAL SQL TRIGGER (using pg_net):
-- Replace <PROJECT_REF> and <ANON_OR_SERVICE_KEY> before running if using SQL.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.notify_incoming_call_push()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'ringing' THEN
    -- Uncomment and fill in your project URL & key if you prefer pg_net over Dashboard Webhooks:
    -- PERFORM net.http_post(
    --   url := 'https://<PROJECT_REF>.supabase.co/functions/v1/send-call-push',
    --   headers := jsonb_build_object(
    --     'Content-Type', 'application/json',
    --     'Authorization', 'Bearer <SERVICE_ROLE_KEY>'
    --   ),
    --   body := jsonb_build_object('record', to_jsonb(NEW))
    -- );
    NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_incoming_call_push ON public.call_sessions;
CREATE TRIGGER trg_notify_incoming_call_push
  AFTER INSERT ON public.call_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_incoming_call_push();

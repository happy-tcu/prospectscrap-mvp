-- 1) Translation column on contacts
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS notes_en text;

-- 2) rate_limits table (service_role only; no policies defined intentionally)
CREATE TABLE IF NOT EXISTS public.rate_limits (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL DEFAULT now(),
  count integer NOT NULL DEFAULT 0
);
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

-- 3) contacts_audit table
CREATE TABLE IF NOT EXISTS public.contacts_audit (
  id bigserial PRIMARY KEY,
  contact_id uuid,
  user_id uuid,
  action text NOT NULL CHECK (action IN ('INSERT','UPDATE','DELETE')),
  diff jsonb,
  ts timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.contacts_audit ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'contacts_audit'
      AND policyname = 'Users see own audit'
  ) THEN
    CREATE POLICY "Users see own audit"
      ON public.contacts_audit
      FOR SELECT
      USING (auth.uid() = user_id);
  END IF;
END$$;

CREATE INDEX IF NOT EXISTS idx_contacts_audit_user_id ON public.contacts_audit(user_id);
CREATE INDEX IF NOT EXISTS idx_contacts_audit_contact_id ON public.contacts_audit(contact_id);

-- Audit trigger function
CREATE OR REPLACE FUNCTION public.log_contact_change()
RETURNS TRIGGER AS $$
DECLARE
  v_contact_id uuid;
  v_user_id uuid;
  v_action text := TG_OP;
  v_diff jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_contact_id := OLD.id;
    v_user_id := OLD.user_id;
    v_diff := jsonb_build_object('before', to_jsonb(OLD), 'after', NULL);
  ELSIF TG_OP = 'INSERT' THEN
    v_contact_id := NEW.id;
    v_user_id := NEW.user_id;
    v_diff := jsonb_build_object('before', NULL, 'after', to_jsonb(NEW));
  ELSE
    v_contact_id := NEW.id;
    v_user_id := NEW.user_id;
    v_diff := jsonb_build_object('before', to_jsonb(OLD), 'after', to_jsonb(NEW));
  END IF;

  INSERT INTO public.contacts_audit (contact_id, user_id, action, diff)
  VALUES (v_contact_id, v_user_id, v_action, v_diff);

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  ELSE
    RETURN NEW;
  END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Triggers (idempotent)
DROP TRIGGER IF EXISTS contacts_audit_insert ON public.contacts;
CREATE TRIGGER contacts_audit_insert
AFTER INSERT ON public.contacts
FOR EACH ROW EXECUTE FUNCTION public.log_contact_change();

DROP TRIGGER IF EXISTS contacts_audit_update ON public.contacts;
CREATE TRIGGER contacts_audit_update
AFTER UPDATE ON public.contacts
FOR EACH ROW EXECUTE FUNCTION public.log_contact_change();

DROP TRIGGER IF EXISTS contacts_audit_delete ON public.contacts;
CREATE TRIGGER contacts_audit_delete
AFTER DELETE ON public.contacts
FOR EACH ROW EXECUTE FUNCTION public.log_contact_change();

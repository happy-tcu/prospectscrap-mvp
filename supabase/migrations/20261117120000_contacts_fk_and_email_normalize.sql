-- Contacts: add FK to auth.users, normalize emails, enforce normalization going
-- forward via trigger, and add a composite index to speed up dedupe lookups.

-- 1) Remove any orphan rows so the FK can be added cleanly.
DELETE FROM public.contacts
WHERE user_id NOT IN (SELECT id FROM auth.users);

-- Add FK only if it does not already exist.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'contacts_user_id_fkey'
      AND conrelid = 'public.contacts'::regclass
  ) THEN
    ALTER TABLE public.contacts
      ADD CONSTRAINT contacts_user_id_fkey
      FOREIGN KEY (user_id)
      REFERENCES auth.users(id)
      ON DELETE CASCADE;
  END IF;
END
$$;

-- 2) Normalize existing emails to lowercase + trimmed.
UPDATE public.contacts
SET email = lower(trim(email))
WHERE email IS NOT NULL
  AND email <> lower(trim(email));

-- 3) Trigger-based normalization so inserts/updates are forgiving.
CREATE OR REPLACE FUNCTION public.normalize_contact_email()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.email IS NOT NULL THEN
    NEW.email := lower(trim(NEW.email));
    IF NEW.email = '' THEN
      NEW.email := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS normalize_contact_email_trigger ON public.contacts;
CREATE TRIGGER normalize_contact_email_trigger
BEFORE INSERT OR UPDATE OF email ON public.contacts
FOR EACH ROW
EXECUTE FUNCTION public.normalize_contact_email();

-- 4) Composite index for the batch-save dedupe lookup (user_id, email).
CREATE INDEX IF NOT EXISTS idx_contacts_user_id_email
  ON public.contacts(user_id, email);

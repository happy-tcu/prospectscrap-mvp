-- ============================================================
-- Programs (shared workspaces) — core schema + RLS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.programs ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.program_members (
  program_id uuid NOT NULL REFERENCES public.programs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (program_id, user_id)
);

ALTER TABLE public.program_members ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.program_invites (
  token text PRIMARY KEY,
  program_id uuid NOT NULL REFERENCES public.programs(id) ON DELETE CASCADE,
  email text,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '14 days',
  accepted_at timestamptz,
  accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE public.program_invites ENABLE ROW LEVEL SECURITY;

-- Contacts can belong to a program (shared) or stay personal (NULL)
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS program_id uuid REFERENCES public.programs(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_program_id ON public.contacts(program_id);
CREATE INDEX IF NOT EXISTS idx_program_members_user ON public.program_members(user_id);

-- -----------------------------------------------------------
-- Helper: is caller a member of the program?
-- -----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_program_member(p_program uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.program_members
    WHERE program_id = p_program AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_program_admin(p_program uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.program_members
    WHERE program_id = p_program
      AND user_id = auth.uid()
      AND role IN ('owner', 'admin')
  );
$$;

-- -----------------------------------------------------------
-- Programs RLS
-- -----------------------------------------------------------
DROP POLICY IF EXISTS "Members see programs" ON public.programs;
CREATE POLICY "Members see programs" ON public.programs
  FOR SELECT USING (public.is_program_member(id));

DROP POLICY IF EXISTS "Authed can create programs" ON public.programs;
CREATE POLICY "Authed can create programs" ON public.programs
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = created_by);

DROP POLICY IF EXISTS "Admins update programs" ON public.programs;
CREATE POLICY "Admins update programs" ON public.programs
  FOR UPDATE USING (public.is_program_admin(id))
  WITH CHECK (public.is_program_admin(id));

DROP POLICY IF EXISTS "Owners delete programs" ON public.programs;
CREATE POLICY "Owners delete programs" ON public.programs
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM public.program_members
      WHERE program_id = programs.id AND user_id = auth.uid() AND role = 'owner')
  );

-- Trigger: when a program is created, add the creator as owner
CREATE OR REPLACE FUNCTION public.handle_program_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.program_members (program_id, user_id, role)
  VALUES (NEW.id, NEW.created_by, 'owner')
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS programs_add_owner ON public.programs;
CREATE TRIGGER programs_add_owner
  AFTER INSERT ON public.programs
  FOR EACH ROW EXECUTE FUNCTION public.handle_program_insert();

-- -----------------------------------------------------------
-- Program members RLS
-- -----------------------------------------------------------
DROP POLICY IF EXISTS "Members see members" ON public.program_members;
CREATE POLICY "Members see members" ON public.program_members
  FOR SELECT USING (public.is_program_member(program_id));

DROP POLICY IF EXISTS "Admins manage members" ON public.program_members;
CREATE POLICY "Admins manage members" ON public.program_members
  FOR ALL USING (public.is_program_admin(program_id))
  WITH CHECK (public.is_program_admin(program_id));

-- Allow a user to insert themselves when accepting an invite (handled via SECURITY DEFINER RPC below)
DROP POLICY IF EXISTS "Users can leave" ON public.program_members;
CREATE POLICY "Users can leave" ON public.program_members
  FOR DELETE USING (user_id = auth.uid());

-- -----------------------------------------------------------
-- Program invites RLS
-- -----------------------------------------------------------
DROP POLICY IF EXISTS "Admins manage invites" ON public.program_invites;
CREATE POLICY "Admins manage invites" ON public.program_invites
  FOR ALL USING (public.is_program_admin(program_id))
  WITH CHECK (public.is_program_admin(program_id));

-- -----------------------------------------------------------
-- Accept-invite RPC (security definer so the caller can
-- insert themselves into program_members through policies that
-- otherwise wouldn't allow it)
-- -----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accept_program_invite(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invite public.program_invites%ROWTYPE;
  v_uid uuid;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_invite FROM public.program_invites WHERE token = p_token;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invite not found';
  END IF;
  IF v_invite.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invite already used';
  END IF;
  IF v_invite.expires_at < now() THEN
    RAISE EXCEPTION 'Invite expired';
  END IF;

  INSERT INTO public.program_members (program_id, user_id, role)
  VALUES (v_invite.program_id, v_uid, v_invite.role)
  ON CONFLICT (program_id, user_id) DO NOTHING;

  UPDATE public.program_invites
     SET accepted_at = now(), accepted_by = v_uid
   WHERE token = p_token;

  RETURN v_invite.program_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.accept_program_invite(text) TO authenticated;

-- Public read of an invite preview (name/email) so the join page can show context
CREATE OR REPLACE FUNCTION public.preview_program_invite(p_token text)
RETURNS TABLE(program_id uuid, program_name text, role text, expires_at timestamptz, accepted boolean)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT i.program_id, p.name, i.role, i.expires_at, i.accepted_at IS NOT NULL
  FROM public.program_invites i
  JOIN public.programs p ON p.id = i.program_id
  WHERE i.token = p_token;
$$;

GRANT EXECUTE ON FUNCTION public.preview_program_invite(text) TO anon, authenticated;

-- -----------------------------------------------------------
-- Rewrite contacts RLS to honor program sharing
-- -----------------------------------------------------------
DROP POLICY IF EXISTS "Users can view their own contacts" ON public.contacts;
CREATE POLICY "Users can view their own contacts" ON public.contacts
  FOR SELECT USING (
    auth.uid() = user_id
    OR (program_id IS NOT NULL AND public.is_program_member(program_id))
  );

DROP POLICY IF EXISTS "Users can create their own contacts" ON public.contacts;
CREATE POLICY "Users can create their own contacts" ON public.contacts
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND (program_id IS NULL OR public.is_program_member(program_id))
  );

DROP POLICY IF EXISTS "Users can update their own contacts" ON public.contacts;
CREATE POLICY "Users can update their own contacts" ON public.contacts
  FOR UPDATE USING (
    auth.uid() = user_id
    OR (program_id IS NOT NULL AND public.is_program_admin(program_id))
  );

DROP POLICY IF EXISTS "Users can delete their own contacts" ON public.contacts;
CREATE POLICY "Users can delete their own contacts" ON public.contacts
  FOR DELETE USING (
    auth.uid() = user_id
    OR (program_id IS NOT NULL AND public.is_program_admin(program_id))
  );

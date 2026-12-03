-- Beta feedback. Users can insert; only service_role can read (or you query in dashboard).
CREATE TABLE IF NOT EXISTS public.feedback (
  id bigserial PRIMARY KEY,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  email text,
  rating text CHECK (rating IN ('good', 'meh', 'bad')),
  message text NOT NULL,
  page text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;

-- Anyone signed in can insert their own feedback.
DROP POLICY IF EXISTS "Authed can insert own feedback" ON public.feedback;
CREATE POLICY "Authed can insert own feedback"
  ON public.feedback
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid() OR user_id IS NULL);

-- Users can see their own submissions back.
DROP POLICY IF EXISTS "Users see own feedback" ON public.feedback;
CREATE POLICY "Users see own feedback"
  ON public.feedback
  FOR SELECT
  USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_feedback_created_at ON public.feedback(created_at DESC);

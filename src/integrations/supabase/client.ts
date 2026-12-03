import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

// Fallback values preserve existing deployments while env-based config is rolled out.
const FALLBACK_SUPABASE_URL = "https://uthskomnelnrfrlhytab.supabase.co";
const FALLBACK_SUPABASE_PUBLISHABLE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV0aHNrb21uZWxucmZybGh5dGFiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTgyOTcyNDQsImV4cCI6MjA3Mzg3MzI0NH0.xgaBlNsOOrtVeIN6eQbTJjN9aLucArZAX0_-ikB-tyQ";

const SUPABASE_URL =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? FALLBACK_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ??
  FALLBACK_SUPABASE_PUBLISHABLE_KEY;

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  throw new Error(
    "Supabase configuration missing: set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in your environment."
  );
}

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: localStorage,
    persistSession: true,
    autoRefreshToken: true,
  }
});

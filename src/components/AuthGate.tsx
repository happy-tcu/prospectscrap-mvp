import { useEffect, useState, FormEvent } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Loader2, Mail, CheckCircle2, Scan, Users, Download, Lock,
} from '@/lib/icons';
import { toast } from 'sonner';

const AuthGate = ({ children }: { children: React.ReactNode }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setChecking(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmed = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(trimmed)) {
      setError('Enter a valid email');
      return;
    }
    setSubmitting(true);
    const { error: otpError } = await supabase.auth.signInWithOtp({
      email: trimmed,
      options: { emailRedirectTo: window.location.origin },
    });
    setSubmitting(false);
    if (otpError) {
      setError(otpError.message);
      toast.error(otpError.message);
      return;
    }
    setSent(true);
    toast.success('Check your email for the sign-in link.');
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (session) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-background">
      {/* Left: brand + marketing */}
      <div className="relative hidden lg:flex flex-col justify-between overflow-hidden p-12 bg-[#0B1430] text-white">
        {/* Soft gradient / mesh */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(1200px 500px at -10% -10%, rgba(72,128,255,0.45), transparent 60%), radial-gradient(900px 500px at 110% 110%, rgba(98,38,239,0.35), transparent 60%)',
          }}
        />
        {/* Subtle grid */}
        <div
          className="absolute inset-0 opacity-[0.08] pointer-events-none"
          style={{
            backgroundImage:
              'linear-gradient(to right, white 1px, transparent 1px), linear-gradient(to bottom, white 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />

        <div className="relative flex items-center gap-3">
          <img src="/logo.svg" alt="" className="h-10 w-10" />
          <span className="font-bold text-lg tracking-tight">Prospect Scrap</span>
        </div>

        <div className="relative space-y-8 max-w-md">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/5 px-3 py-1 text-xs font-semibold text-white/80 backdrop-blur-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-[#00B69B]" />
              AI-powered OCR for higher ed
            </div>
            <h1 className="text-4xl font-bold leading-[1.1] tracking-tight">
              Turn paper cards into clean,<br />
              <span className="text-[#4880FF]">searchable data in seconds.</span>
            </h1>
            <p className="text-white/70 text-base">
              Admissions counselors, recruiters, and enrollment teams:
              capture every business card and prospect form at the event, review in-app,
              and export clean rosters when you're back at your desk.
            </p>
          </div>

          <ul className="space-y-3">
            <Feature icon={<Scan className="h-5 w-5" />} text="Batch-scan dozens of cards at once — mixed types supported" />
            <Feature icon={<Users className="h-5 w-5" />} text="Dedupe, edit, and organize by event and school" />
            <Feature icon={<Download className="h-5 w-5" />} text="Export to Excel, CSV, JSON, or vCard — one click" />
            <Feature icon={<Lock className="h-5 w-5" />} text="Row-level security — your contacts stay yours" />
          </ul>
        </div>

        <div className="relative text-xs text-white/50">
          © {new Date().getFullYear()} Prospect Scrap. Private beta.
        </div>
      </div>

      {/* Right: auth card */}
      <div className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm space-y-8">
          {/* Mobile-only brand header (hidden on lg) */}
          <div className="lg:hidden flex flex-col items-center text-center gap-3">
            <img src="/logo.svg" alt="Prospect Scrap" className="h-14 w-14" />
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Prospect Scrap</h1>
              <p className="text-sm text-muted-foreground mt-1">
                Turn paper cards into searchable data in seconds.
              </p>
            </div>
          </div>

          {sent ? (
            <div className="text-center space-y-4 py-6">
              <div className="inline-flex items-center justify-center h-14 w-14 rounded-full bg-success/10 mx-auto">
                <CheckCircle2 className="h-8 w-8 text-success" />
              </div>
              <div className="space-y-1">
                <h2 className="text-xl font-semibold">Link sent</h2>
                <p className="text-sm text-muted-foreground">
                  Check <span className="font-medium text-foreground">{email}</span> and
                  tap the sign-in link. You can close this tab.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => { setSent(false); setEmail(''); }}
              >
                Use a different email
              </Button>
            </div>
          ) : (
            <>
              <div className="hidden lg:block space-y-1">
                <h2 className="text-2xl font-bold tracking-tight">Welcome back</h2>
                <p className="text-sm text-muted-foreground">
                  Sign in with a magic link. No password to remember.
                </p>
              </div>

              <Button
                type="button"
                variant="outline"
                className="w-full h-11 font-semibold gap-2"
                onClick={async () => {
                  const { error: oErr } = await supabase.auth.signInWithOAuth({
                    provider: 'google',
                    options: { redirectTo: window.location.origin },
                  });
                  if (oErr) {
                    toast.error(oErr.message);
                  }
                }}
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                  <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                  <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                  <path d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.61z" fill="#FBBC05"/>
                  <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                </svg>
                Continue with Google
              </Button>

              <div className="flex items-center gap-3">
                <div className="h-px bg-border flex-1" />
                <span className="text-xs text-muted-foreground font-medium">or</span>
                <div className="h-px bg-border flex-1" />
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="auth-email" className="text-sm font-semibold">Email</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="auth-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email"
                      autoFocus
                      placeholder="you@school.edu"
                      className="pl-9 h-11"
                      aria-invalid={!!error}
                      aria-describedby={error ? 'auth-error' : undefined}
                    />
                  </div>
                  {error && (
                    <p id="auth-error" className="text-sm text-destructive">{error}</p>
                  )}
                </div>
                <Button type="submit" className="w-full h-11 font-semibold" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      Sending...
                    </>
                  ) : (
                    'Send magic link'
                  )}
                </Button>
                <p className="text-xs text-center text-muted-foreground pt-2">
                  By continuing you agree to our terms. We'll email you a one-click sign-in link.
                </p>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const Feature = ({ icon, text }: { icon: React.ReactNode; text: string }) => (
  <li className="flex items-start gap-3">
    <span className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-[#4880FF] shrink-0">
      {icon}
    </span>
    <span className="text-sm text-white/85 leading-relaxed">{text}</span>
  </li>
);

export default AuthGate;

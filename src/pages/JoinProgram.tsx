import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, Users, CheckCircle2 } from '@/lib/icons';
import { supabase } from '@/integrations/supabase/client';
import { useProgram } from '@/contexts/ProgramContext';
import { toast } from 'sonner';

interface PreviewRow {
  program_id: string;
  program_name: string;
  role: string;
  expires_at: string;
  accepted: boolean;
}

const INTENT_KEY = 'prospectscrap.joinIntent';

const JoinProgram: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { refresh, setCurrentProgramId } = useProgram();
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<PreviewRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasSession, setHasSession] = useState(false);
  const [accepting, setAccepting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!token) {
        setError('Missing invite token');
        setLoading(false);
        return;
      }
      try {
        const { data: sess } = await supabase.auth.getSession();
        if (!cancelled) setHasSession(!!sess.session);

        const { data, error: rpcErr } = await (supabase as any).rpc('preview_program_invite', {
          p_token: token,
        });
        if (cancelled) return;
        if (rpcErr) {
          setError(rpcErr.message || 'Invalid or expired invite');
        } else if (!data || (Array.isArray(data) && data.length === 0)) {
          setError('Invite not found or already revoked');
        } else {
          const row = Array.isArray(data) ? data[0] : data;
          setPreview(row as PreviewRow);
        }
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Failed to load invite');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    run();

    // Auto-resume accept if user came back signed in with a stored intent
    const sub = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session) {
        setHasSession(true);
      }
    });
    return () => {
      cancelled = true;
      sub.data.subscription.unsubscribe();
    };
  }, [token]);

  const handleSignIn = () => {
    try {
      window.localStorage.setItem(INTENT_KEY, window.location.pathname);
    } catch {
      /* noop */
    }
    navigate('/');
  };

  const handleAccept = async () => {
    if (!token) return;
    setAccepting(true);
    try {
      const { data, error: rpcErr } = await (supabase as any).rpc('accept_program_invite', {
        p_token: token,
      });
      if (rpcErr) throw rpcErr;
      const programId = (typeof data === 'string' ? data : data?.toString?.()) as string;
      await refresh();
      if (programId) setCurrentProgramId(programId);
      toast.success(`Joined ${preview?.program_name || 'program'}`);
      try {
        window.localStorage.removeItem(INTENT_KEY);
      } catch {
        /* noop */
      }
      navigate('/');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to accept invite');
    } finally {
      setAccepting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            Program invite
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <div className="py-6 flex items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : error ? (
            <>
              <p className="text-sm text-destructive">{error}</p>
              <Button variant="outline" onClick={() => navigate('/')} className="w-full">
                Go home
              </Button>
            </>
          ) : preview ? (
            <>
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">You've been invited to join</p>
                <h2 className="text-xl font-bold">{preview.program_name}</h2>
                <div className="flex items-center gap-2 pt-1">
                  <Badge variant="secondary" className="text-xs">
                    Role: {preview.role}
                  </Badge>
                  {preview.accepted && (
                    <Badge variant="outline" className="text-xs">
                      <CheckCircle2 className="h-3 w-3 mr-1" />
                      Already accepted
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground pt-2">
                  Expires {new Date(preview.expires_at).toLocaleString()}
                </p>
              </div>

              {preview.accepted ? (
                <Button onClick={() => navigate('/')} className="w-full">
                  Go to dashboard
                </Button>
              ) : !hasSession ? (
                <Button onClick={handleSignIn} className="w-full">
                  Sign in to accept
                </Button>
              ) : (
                <Button onClick={handleAccept} disabled={accepting} className="w-full">
                  {accepting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                  Accept invite
                </Button>
              )}
            </>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
};

export default JoinProgram;

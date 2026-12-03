import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Loader2 } from '@/lib/icons';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

export const FEEDBACK_OPEN_EVENT = 'prospectscrap:open-feedback';

type Rating = 'good' | 'meh' | 'bad' | null;

const FeedbackDialog = () => {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [rating, setRating] = useState<Rating>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const handler = () => setOpen(true);
    window.addEventListener(FEEDBACK_OPEN_EVENT, handler);
    return () => window.removeEventListener(FEEDBACK_OPEN_EVENT, handler);
  }, []);

  const submit = async () => {
    if (!message.trim()) {
      toast.error('Add a short message first.');
      return;
    }
    setSubmitting(true);
    const { data: sess } = await supabase.auth.getSession();
    const user = sess.session?.user;
    const { error } = await (supabase as any).from('feedback').insert({
      user_id: user?.id ?? null,
      email: user?.email ?? null,
      rating,
      message: message.trim(),
      page: window.location.pathname,
      user_agent: navigator.userAgent.slice(0, 500),
    });
    setSubmitting(false);
    if (error) {
      console.error(error);
      toast.error(error.message || 'Could not send feedback.');
      return;
    }
    toast.success('Thanks — got it.');
    setMessage('');
    setRating(null);
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Send feedback</DialogTitle>
          <DialogDescription>
            Bugs, confusing bits, feature requests — anything helps. We read everything.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label className="text-sm font-semibold">How's it going?</Label>
            <div className="flex gap-2">
              {([
                { k: 'good', e: '🙂', l: 'Good' },
                { k: 'meh', e: '😐', l: 'Meh' },
                { k: 'bad', e: '😕', l: 'Rough' },
              ] as const).map((r) => (
                <button
                  key={r.k}
                  type="button"
                  onClick={() => setRating(r.k)}
                  className={`flex-1 py-3 rounded-lg border text-sm font-medium transition-all flex flex-col items-center gap-1 ${
                    rating === r.k
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border hover:border-primary/40 bg-card text-muted-foreground'
                  }`}
                >
                  <span className="text-xl leading-none">{r.e}</span>
                  <span>{r.l}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="fb-msg" className="text-sm font-semibold">What's on your mind?</Label>
            <Textarea
              id="fb-msg"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="A bug, a confusing screen, something missing, an idea..."
              rows={5}
              maxLength={2000}
            />
            <p className="text-xs text-muted-foreground">
              We'll see your email and the page you're on. Max 2000 characters.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={submit} disabled={submitting || !message.trim()}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Send feedback
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default FeedbackDialog;

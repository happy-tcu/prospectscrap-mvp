import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/integrations/supabase/client';
import { Mail } from '@/lib/icons';
import { toast } from 'sonner';

interface ComposeEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contactId?: string;
  toEmail: string;
  toName?: string;
}

export const ComposeEmailDialog: React.FC<ComposeEmailDialogProps> = ({
  open,
  onOpenChange,
  contactId,
  toEmail,
  toName,
}) => {
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (open) {
      setSubject('');
      setBody('');
    }
  }, [open]);

  const greetingName = toName?.split(' ')[0] || 'there';

  const handleSend = async () => {
    const trimmedSubject = subject.trim();
    const trimmedBody = body.trim();
    if (!trimmedSubject) {
      toast.error('Subject is required');
      return;
    }
    if (!trimmedBody) {
      toast.error('Message body is required');
      return;
    }
    if (!toEmail) {
      toast.error('No recipient email on this contact');
      return;
    }

    setSending(true);
    try {
      const { data, error } = await supabase.functions.invoke('send-contact-email', {
        body: {
          to: toEmail,
          subject: trimmedSubject,
          body: trimmedBody,
          contact_id: contactId,
        },
      });
      if (error) {
        const msg = (error as any)?.context?.body
          ? (() => {
              try {
                const parsed = JSON.parse((error as any).context.body);
                return parsed?.message || parsed?.error || error.message;
              } catch {
                return error.message;
              }
            })()
          : error.message;
        toast.error(`Send failed: ${msg}`);
        return;
      }
      if ((data as any)?.error) {
        toast.error(`Send failed: ${(data as any).message || (data as any).error}`);
        return;
      }
      toast.success(`Email sent to ${toEmail}`);
      onOpenChange(false);
    } catch (e: any) {
      toast.error(`Send failed: ${e?.message || 'unknown error'}`);
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-primary" />
            Email {toName || toEmail}
          </DialogTitle>
          <DialogDescription>
            Sent from your ProspectScrap account. Replies will go to your own email address.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">To</Label>
            <Input value={toEmail} disabled className="bg-muted/50" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="compose-subject" className="text-xs">Subject</Label>
            <Input
              id="compose-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Great to meet you"
              maxLength={300}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="compose-body" className="text-xs">Message</Label>
            <Textarea
              id="compose-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={`Hi ${greetingName},\n\nIt was great meeting you...`}
              rows={10}
              maxLength={20000}
            />
            <p className="text-xs text-muted-foreground">
              {body.length}/20000 characters
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={sending}>
            Cancel
          </Button>
          <Button onClick={handleSend} disabled={sending || !subject.trim() || !body.trim()}>
            {sending ? 'Sending...' : 'Send email'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ComposeEmailDialog;

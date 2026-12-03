import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ArrowLeft, Users, Plus, Loader2, Trash2, Mail, MoreVertical, Check } from '@/lib/icons';
import { useAuth } from '@/contexts/AuthContext';
import { useProgram } from '@/contexts/ProgramContext';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

type Role = 'owner' | 'admin' | 'member';

interface Program {
  id: string;
  name: string;
  description: string | null;
  created_by: string;
  created_at: string;
}

interface Member {
  user_id: string;
  role: Role;
  joined_at: string;
  email?: string | null;
}

interface Invite {
  token: string;
  program_id: string;
  email: string | null;
  role: Role;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  accepted_by: string | null;
}

const randomToken = (len = 24) => {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  // base64url
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const inviteStatus = (inv: Invite): 'accepted' | 'expired' | 'pending' => {
  if (inv.accepted_at) return 'accepted';
  if (new Date(inv.expires_at).getTime() < Date.now()) return 'expired';
  return 'pending';
};

const ProgramDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { memberships, refresh: refreshMemberships, setCurrentProgramId } = useProgram();

  const [program, setProgram] = useState<Program | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loading, setLoading] = useState(true);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('member');
  const [inviting, setInviting] = useState(false);
  const [lastInviteUrl, setLastInviteUrl] = useState<string | null>(null);

  const myMembership = memberships.find((m) => m.program_id === id) || null;
  const myRole: Role | null = myMembership?.role ?? null;
  const isOwner = myRole === 'owner';
  const canInvite = myRole === 'owner' || myRole === 'admin';

  const loadAll = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [pRes, mRes, iRes] = await Promise.all([
        (supabase as any).from('programs').select('*').eq('id', id).single(),
        (supabase as any).from('program_members').select('user_id, role, joined_at').eq('program_id', id),
        (supabase as any).from('program_invites').select('*').eq('program_id', id).order('created_at', { ascending: false }),
      ]);
      if (pRes.error) throw pRes.error;
      setProgram(pRes.data as Program);
      setMembers((mRes.data || []) as Member[]);
      setInvites((iRes.data || []) as Invite[]);
    } catch (err: any) {
      console.error(err);
      toast.error(err?.message || 'Failed to load program');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Invite link copied');
    } catch {
      toast.error('Could not copy — select and copy manually');
    }
  };

  const handleCreateInvite = async () => {
    if (!user || !id) return;
    setInviting(true);
    try {
      const token = randomToken(24);
      const expires = new Date();
      expires.setDate(expires.getDate() + 7);
      const payload: any = {
        token,
        program_id: id,
        email: inviteEmail.trim() ? inviteEmail.trim().toLowerCase() : null,
        role: inviteRole,
        created_by: user.id,
        expires_at: expires.toISOString(),
      };
      const { error } = await (supabase as any).from('program_invites').insert(payload);
      if (error) throw error;
      const url = `${window.location.origin}/join/${token}`;
      setLastInviteUrl(url);
      await copyUrl(url);
      setInviteEmail('');
      setInviteRole('member');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create invite');
    } finally {
      setInviting(false);
    }
  };

  const handleLeave = async () => {
    if (!user || !id) return;
    try {
      const { error } = await (supabase as any)
        .from('program_members')
        .delete()
        .eq('program_id', id)
        .eq('user_id', user.id);
      if (error) throw error;
      toast.success('Left program');
      await refreshMemberships();
      setCurrentProgramId(null);
      navigate('/programs');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to leave program');
    }
  };

  const handleDeleteProgram = async () => {
    if (!id) return;
    try {
      const { error } = await (supabase as any).from('programs').delete().eq('id', id);
      if (error) throw error;
      toast.success('Program deleted');
      await refreshMemberships();
      setCurrentProgramId(null);
      navigate('/programs');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete program');
    }
  };

  const handleRevokeInvite = async (token: string) => {
    try {
      const { error } = await (supabase as any).from('program_invites').delete().eq('token', token);
      if (error) throw error;
      toast.success('Invite revoked');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to revoke invite');
    }
  };

  const invitesGrouped = useMemo(() => {
    const pending: Invite[] = [];
    const expired: Invite[] = [];
    const accepted: Invite[] = [];
    invites.forEach((inv) => {
      const s = inviteStatus(inv);
      if (s === 'pending') pending.push(inv);
      else if (s === 'expired') expired.push(inv);
      else accepted.push(inv);
    });
    return { pending, expired, accepted };
  }, [invites]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!program) {
    return (
      <div className="py-16 text-center space-y-3">
        <p className="text-muted-foreground">Program not found or you don't have access.</p>
        <Button variant="outline" onClick={() => navigate('/programs')}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to programs
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 py-4">
        <div className="min-w-0">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/programs')}
            className="-ml-2 mb-2"
          >
            <ArrowLeft className="h-4 w-4 mr-1" />
            Programs
          </Button>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight truncate">
            {program.name}
          </h1>
          {program.description && (
            <p className="text-muted-foreground text-sm mt-1">{program.description}</p>
          )}
          {myRole && (
            <Badge variant="secondary" className="mt-2 text-xs">
              You are {myRole}
            </Badge>
          )}
        </div>
        <div className="flex gap-2 shrink-0">
          {myRole && !isOwner && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" size="sm">
                  Leave
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Leave this program?</AlertDialogTitle>
                  <AlertDialogDescription>
                    You'll lose access to shared contacts in {program.name}.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleLeave}>Leave</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          {isOwner && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="destructive" size="sm">
                  <Trash2 className="h-4 w-4 mr-2" />
                  Delete
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete this program?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This permanently removes the program and revokes everyone's access. Contacts
                    tagged to this program will also lose their shared status.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleDeleteProgram}>Delete</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <Users className="h-4 w-4" />
            Members ({members.length})
          </CardTitle>
          {canInvite && (
            <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="h-4 w-4 mr-2" />
                  Invite member
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Invite to {program.name}</DialogTitle>
                  <DialogDescription>
                    Generate a share link. Optionally tie it to an email.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                  <div>
                    <Label htmlFor="invite-email">Email (optional)</Label>
                    <Input
                      id="invite-email"
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="teammate@school.edu"
                    />
                  </div>
                  <div>
                    <Label htmlFor="invite-role">Role</Label>
                    <select
                      id="invite-role"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as Role)}
                      className="mt-1 w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                  {lastInviteUrl && (
                    <div className="rounded-md border bg-muted/40 p-3 space-y-2">
                      <Label className="text-xs">Share this link</Label>
                      <div className="flex gap-2">
                        <Input readOnly value={lastInviteUrl} className="font-mono text-xs" />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => copyUrl(lastInviteUrl)}
                        >
                          Copy
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setInviteOpen(false);
                      setLastInviteUrl(null);
                    }}
                  >
                    Close
                  </Button>
                  <Button onClick={handleCreateInvite} disabled={inviting}>
                    {inviting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                    Generate invite
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </CardHeader>
        <CardContent>
          {members.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">No members yet.</p>
          ) : (
            <ul className="divide-y">
              {members.map((m) => (
                <li
                  key={m.user_id}
                  className="flex items-center justify-between py-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">
                      {m.user_id === user?.id ? 'You' : m.user_id.slice(0, 8)}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Joined {new Date(m.joined_at).toLocaleDateString()}
                    </div>
                  </div>
                  <Badge variant={m.role === 'owner' ? 'default' : 'secondary'} className="text-xs">
                    {m.role}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {canInvite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Mail className="h-4 w-4" />
              Invites
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <InviteGroup
              label="Pending"
              rows={invitesGrouped.pending}
              onRevoke={canInvite ? handleRevokeInvite : undefined}
              onCopy={copyUrl}
            />
            <InviteGroup
              label="Expired"
              rows={invitesGrouped.expired}
              onRevoke={canInvite ? handleRevokeInvite : undefined}
              onCopy={copyUrl}
              muted
            />
            <InviteGroup
              label="Accepted"
              rows={invitesGrouped.accepted}
              muted
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
};

const InviteGroup: React.FC<{
  label: string;
  rows: Invite[];
  onRevoke?: (token: string) => void;
  onCopy?: (url: string) => void;
  muted?: boolean;
}> = ({ label, rows, onRevoke, onCopy, muted }) => {
  if (rows.length === 0) return null;
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
        {label} ({rows.length})
      </h4>
      <ul className="divide-y">
        {rows.map((inv) => {
          const url = `${window.location.origin}/join/${inv.token}`;
          return (
            <li key={inv.token} className="flex items-center justify-between py-2 gap-3">
              <div className="min-w-0 text-sm">
                <div className={`font-medium truncate ${muted ? 'text-muted-foreground' : ''}`}>
                  {inv.email || 'Anyone with the link'}
                </div>
                <div className="text-xs text-muted-foreground">
                  {inv.role} · expires {new Date(inv.expires_at).toLocaleDateString()}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onCopy && (
                  <Button variant="outline" size="sm" onClick={() => onCopy(url)}>
                    Copy link
                  </Button>
                )}
                {onRevoke && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm">
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => onRevoke(inv.token)}>
                        <Trash2 className="h-4 w-4 mr-2" />
                        Revoke
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                {!onRevoke && !onCopy && (
                  <Check className="h-4 w-4 text-muted-foreground" />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default ProgramDetail;

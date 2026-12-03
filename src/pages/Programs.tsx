import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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
import { Building, Plus, ArrowRight, Loader2 } from '@/lib/icons';
import { useAuth } from '@/contexts/AuthContext';
import { useProgram } from '@/contexts/ProgramContext';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

const Programs: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { memberships, refresh, loading, setCurrentProgramId } = useProgram();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);

  const handleCreate = async () => {
    if (!user || !name.trim()) return;
    setCreating(true);
    try {
      const { data, error } = await (supabase as any)
        .from('programs')
        .insert({ name: name.trim(), description: description.trim() || null, created_by: user.id })
        .select('id')
        .single();
      if (error) throw error;
      toast.success('Program created');
      setOpen(false);
      setName('');
      setDescription('');
      await refresh();
      if (data?.id) {
        setCurrentProgramId(data.id);
        navigate(`/programs/${data.id}`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create program');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4 py-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Programs</h1>
          <p className="text-muted-foreground text-sm">
            Shared workspaces for teams to collaborate on contacts.
          </p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="h-4 w-4 mr-2" />
              Create program
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create a program</DialogTitle>
              <DialogDescription>
                A program is a shared workspace. You'll be the owner.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <Label htmlFor="program-name">Name</Label>
                <Input
                  id="program-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Fall 2026 Recruiting"
                  autoFocus
                />
              </div>
              <div>
                <Label htmlFor="program-desc">Description (optional)</Label>
                <Textarea
                  id="program-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What is this workspace for?"
                  rows={3}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)} disabled={creating}>
                Cancel
              </Button>
              <Button onClick={handleCreate} disabled={creating || !name.trim()}>
                {creating ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                Create
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : memberships.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <Building className="h-10 w-10 mx-auto text-muted-foreground" />
            <h3 className="text-lg font-semibold">No programs yet</h3>
            <p className="text-sm text-muted-foreground">
              Create your first program to collaborate on contacts with a team.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {memberships.map((m) => (
            <Card
              key={m.program_id}
              className="cursor-pointer hover:border-primary/60 transition-colors"
              onClick={() => navigate(`/programs/${m.program_id}`)}
            >
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between gap-2 text-base">
                  <span className="truncate">{m.name}</span>
                  <Badge variant={m.role === 'owner' ? 'default' : 'secondary'} className="text-xs">
                    {m.role}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground min-h-[2.5rem] line-clamp-2">
                  {m.description || 'No description'}
                </p>
                <div className="flex justify-end">
                  <Button variant="ghost" size="sm" className="gap-1">
                    Open <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default Programs;

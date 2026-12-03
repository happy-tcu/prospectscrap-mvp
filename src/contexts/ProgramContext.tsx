import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

export type ProgramRole = 'owner' | 'admin' | 'member';

export interface ProgramMembership {
  program_id: string;
  role: ProgramRole;
  name: string;
  description: string | null;
  created_by: string | null;
  created_at: string | null;
}

interface ProgramContextType {
  memberships: ProgramMembership[];
  currentProgramId: string | null;
  setCurrentProgramId: (id: string | null) => void;
  refresh: () => Promise<void>;
  loading: boolean;
}

const STORAGE_KEY = 'prospectscrap.currentProgramId';

const ProgramContext = createContext<ProgramContextType | undefined>(undefined);

export const ProgramProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [memberships, setMemberships] = useState<ProgramMembership[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentProgramId, setCurrentProgramIdState] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const v = window.localStorage.getItem(STORAGE_KEY);
    return v && v !== 'null' ? v : null;
  });

  const setCurrentProgramId = useCallback((id: string | null) => {
    setCurrentProgramIdState(id);
    try {
      if (id) window.localStorage.setItem(STORAGE_KEY, id);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* noop */
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!user) {
      setMemberships([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from('program_members')
        .select('program_id, role, programs:program_id ( id, name, description, created_by, created_at )')
        .eq('user_id', user.id);
      if (error) throw error;
      const rows: ProgramMembership[] = (data || [])
        .map((r: any) => ({
          program_id: r.program_id,
          role: r.role as ProgramRole,
          name: r.programs?.name ?? 'Untitled',
          description: r.programs?.description ?? null,
          created_by: r.programs?.created_by ?? null,
          created_at: r.programs?.created_at ?? null,
        }))
        .sort((a: ProgramMembership, b: ProgramMembership) => a.name.localeCompare(b.name));
      setMemberships(rows);
      // If currentProgramId no longer in memberships, drop it
      if (currentProgramId && !rows.some((r) => r.program_id === currentProgramId)) {
        setCurrentProgramId(null);
      }
    } catch (err) {
      console.error('[ProgramContext] refresh failed', err);
      setMemberships([]);
    } finally {
      setLoading(false);
    }
  }, [user, currentProgramId, setCurrentProgramId]);

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Realtime subscription on program_members for this user
  useEffect(() => {
    if (!user) return;
    const channel = (supabase as any)
      .channel(`program_members:${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'program_members',
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          refresh();
        }
      )
      .subscribe();
    return () => {
      try {
        (supabase as any).removeChannel(channel);
      } catch {
        /* noop */
      }
    };
  }, [user, refresh]);

  return (
    <ProgramContext.Provider
      value={{ memberships, currentProgramId, setCurrentProgramId, refresh, loading }}
    >
      {children}
    </ProgramContext.Provider>
  );
};

export const useProgram = () => {
  const ctx = useContext(ProgramContext);
  if (!ctx) throw new Error('useProgram must be used within a ProgramProvider');
  return ctx;
};

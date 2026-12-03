import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useProgram } from '@/contexts/ProgramContext';
import { ocrImage, pdfToImages, isPdf, saveContacts, type ContactData, type OcrOptions } from '@/lib/scan';

/* Background scan queue. Lives above the routes, so jobs keep running while the
   user moves between tabs. Jobs are held in memory: closing or reloading the
   browser tab stops them (the page warns before unload while work is pending). */

export type JobStatus = 'queued' | 'converting' | 'reading' | 'ready' | 'saving' | 'saved' | 'failed' | 'cancelled';

// A read contact plus the page it came from (pages finish out of order).
export type QueueResult = ContactData & { _page: number };

export type QueueJob = {
  id: string;
  name: string;
  fileCount: number;
  status: JobStatus;
  total: number;         // pages to read (known after conversion)
  done: number;          // pages finished (ok or failed)
  results: QueueResult[];  // kept in page order
  errors: { page: string; error: string }[];
  options: OcrOptions;
  programId: string | null;
  createdAt: number;
  saved?: { saved: number; skipped: number; failures: string[] };
};

type Ctx = {
  jobs: QueueJob[];
  activeCount: number;
  enqueue: (files: File[], options: Omit<OcrOptions, 'sourceUser' | 'batchId'>, name?: string) => void;
  cancel: (id: string) => void;
  remove: (id: string) => void;
  removeResult: (id: string, index: number) => void;
  save: (id: string) => Promise<void>;
};

const ScanQueueContext = createContext<Ctx | null>(null);
export const useScanQueue = () => useContext(ScanQueueContext);

const PAGE_CONCURRENCY = 3;
const ACTIVE: JobStatus[] = ['queued', 'converting', 'reading', 'saving'];

export const ScanQueueProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const { currentProgramId } = useProgram();
  const [jobs, setJobs] = useState<QueueJob[]>([]);
  const files = useRef(new Map<string, File[]>());
  const cancelled = useRef(new Set<string>());
  const running = useRef(false);

  const patch = useCallback((id: string, fn: (j: QueueJob) => Partial<QueueJob>) => {
    setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...fn(j) } : j)));
  }, []);

  const enqueue: Ctx['enqueue'] = useCallback((list, options, name) => {
    if (!list.length) return;
    const id = crypto.randomUUID();
    files.current.set(id, list);
    const job: QueueJob = {
      id,
      name: name || (list.length === 1 ? list[0].name : `${list.length} files`),
      fileCount: list.length,
      status: 'queued',
      total: list.filter((f) => !isPdf(f)).length,
      done: 0,
      results: [],
      errors: [],
      options: { ...options, sourceUser: user?.email || '', batchId: id },
      programId: currentProgramId,
      createdAt: Date.now(),
    };
    setJobs((js) => [job, ...js]);
    toast.success(`Queued "${job.name}"`, { description: 'You can keep working; it runs in the background.' });
  }, [user?.email, currentProgramId]);

  const process = useCallback(async (job: QueueJob) => {
    const input = files.current.get(job.id) || [];
    const isCancelled = () => cancelled.current.has(job.id);
    try {
      // 1. Convert PDFs to page images
      patch(job.id, () => ({ status: 'converting' }));
      const pages: File[] = [];
      for (const f of input) {
        if (isCancelled()) return;
        if (isPdf(f)) pages.push(...(await pdfToImages(f)));
        else pages.push(f);
        patch(job.id, () => ({ total: pages.length + input.slice(input.indexOf(f) + 1).filter((x) => !isPdf(x)).length }));
      }
      files.current.delete(job.id);
      patch(job.id, () => ({ status: 'reading', total: pages.length }));

      // 2. Read pages with limited concurrency
      let next = 0;
      const worker = async () => {
        while (next < pages.length && !isCancelled()) {
          const idx = next++;
          const page = pages[idx];
          try {
            const contact = await ocrImage(page, job.options);
            patch(job.id, (j) => ({
              done: j.done + 1,
              results: [...j.results, { ...contact, _page: idx + 1 }].sort((a, b) => a._page - b._page),
            }));
          } catch (e) {
            const error = e instanceof Error ? e.message : 'Failed';
            patch(job.id, (j) => ({ done: j.done + 1, errors: [...j.errors, { page: page.name, error }] }));
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(PAGE_CONCURRENCY, pages.length) }, worker));
      if (isCancelled()) return;

      setJobs((js) =>
        js.map((j) => {
          if (j.id !== job.id) return j;
          const status: JobStatus = j.results.length ? 'ready' : 'failed';
          if (status === 'ready') toast.success(`"${j.name}" is ready to review`, { description: `${j.results.length} contact${j.results.length === 1 ? '' : 's'} read${j.errors.length ? `, ${j.errors.length} page(s) failed` : ''}.` });
          else toast.error(`"${j.name}" failed`, { description: j.errors[0]?.error });
          return { ...j, status };
        })
      );
    } catch (e) {
      const error = e instanceof Error ? e.message : 'Failed';
      patch(job.id, (j) => ({ status: 'failed', errors: [...j.errors, { page: job.name, error }] }));
      toast.error(`"${job.name}" failed`, { description: error });
    }
  }, [patch]);

  // Run one job at a time, oldest first.
  useEffect(() => {
    if (running.current) return;
    const next = [...jobs].reverse().find((j) => j.status === 'queued');
    if (!next) return;
    running.current = true;
    process(next).finally(() => { running.current = false; setJobs((js) => [...js]); });
  }, [jobs, process]);

  const cancel = useCallback((id: string) => {
    cancelled.current.add(id);
    files.current.delete(id);
    patch(id, () => ({ status: 'cancelled' }));
  }, [patch]);

  const remove = useCallback((id: string) => {
    cancelled.current.add(id);
    files.current.delete(id);
    setJobs((js) => js.filter((j) => j.id !== id));
  }, []);

  const removeResult = useCallback((id: string, index: number) => {
    patch(id, (j) => ({ results: j.results.filter((_, i) => i !== index) }));
  }, [patch]);

  const save = useCallback(async (id: string) => {
    const job = jobs.find((j) => j.id === id);
    if (!job || !user) return;
    patch(id, () => ({ status: 'saving' }));
    try {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const r = await saveContacts(job.results.map(({ _page, ...c }) => c), user.id, job.programId);
      patch(id, () => ({ status: 'saved', saved: r }));
      const parts = [`${r.saved} saved`];
      if (r.skipped) parts.push(`${r.skipped} duplicate${r.skipped === 1 ? '' : 's'} skipped`);
      if (r.failures.length) parts.push(`${r.failures.length} failed`);
      (r.failures.length ? toast.error : toast.success)(`"${job.name}": ${parts.join(', ')}`, { description: r.failures.slice(0, 2).join('; ') || undefined });
    } catch (e) {
      patch(id, () => ({ status: 'ready' }));
      toast.error('Save failed', { description: e instanceof Error ? e.message : String(e) });
    }
  }, [jobs, user, patch]);

  const activeCount = jobs.filter((j) => ACTIVE.includes(j.status)).length;

  // Warn before closing the browser tab while work is in flight.
  useEffect(() => {
    if (!activeCount) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [activeCount]);

  const value = useMemo(() => ({ jobs, activeCount, enqueue, cancel, remove, removeResult, save }), [jobs, activeCount, enqueue, cancel, remove, removeResult, save]);
  return <ScanQueueContext.Provider value={value}>{children}</ScanQueueContext.Provider>;
};

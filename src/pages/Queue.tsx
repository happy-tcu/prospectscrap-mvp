import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload, Trash2, Save, ArrowUpRight, Download } from '@/lib/icons';
import { toast } from 'sonner';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EXPORT_FORMATS, exportContacts, type ExportContact, type ExportFormat } from '@/lib/export';
import { useScanQueue, type QueueJob, type JobStatus } from '@/contexts/ScanQueueContext';
import { SectionLabel, Segmented } from '@/components/folio/Folio';
import { cn } from '@/lib/utils';

type CardType = 'auto' | 'business_card' | 'prospect_card';

const STATUS_LABEL: Record<JobStatus, string> = {
  queued: 'Waiting',
  converting: 'Converting PDF',
  reading: 'Reading cards',
  ready: 'Ready to review',
  saving: 'Saving',
  saved: 'Saved',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const statusTone = (s: JobStatus) =>
  s === 'ready' ? 'bg-primary text-primary-foreground'
  : s === 'saved' ? 'bg-foreground text-background'
  : s === 'failed' ? 'bg-destructive text-destructive-foreground'
  : s === 'cancelled' ? 'bg-muted text-muted-foreground'
  : 'border border-foreground/70';

// Cycles "", ".", "..", "..." after a running status (static "..." with reduced motion).
const LoadingDots = () => {
  const [n, setN] = useState(3);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setN((x) => (x + 1) % 4), 400);
    return () => clearInterval(t);
  }, []);
  return <span aria-hidden className="inline-block w-[1.2em] text-left">{'.'.repeat(n)}</span>;
};

const timeAgo = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

const Queue = () => {
  const q = useScanQueue();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [cardType, setCardType] = useState<CardType>('auto');
  const [eventName, setEventName] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [drag, setDrag] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  if (!q) return null;

  const add = (list: FileList | File[] | null) => {
    const files = Array.from(list || []).filter((f) => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.(pdf|heic|heif)$/i.test(f.name));
    if (!files.length) return;
    q.enqueue(files, { cardType, eventName, schoolName, eventDate });
    if (inputRef.current) inputRef.current.value = '';
  };

  const inputCls = 'w-full bg-card border border-border px-3 py-2 text-sm outline-none focus:border-foreground';

  return (
    <div className="max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-foreground/80">
        <div className="text-sm">
          <span className="font-semibold">Prospect Scrap</span>
          <span className="text-muted-foreground"> | Scan queue</span>
        </div>
        <div className="font-mono text-xs text-muted-foreground">
          {q.activeCount ? `${q.activeCount} job${q.activeCount === 1 ? '' : 's'} in progress` : 'Idle'}
        </div>
      </div>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-x-12 gap-y-10 pt-8 pb-12">
        <div className="lg:col-span-5 space-y-6">
          <SectionLabel n={1}>Queue</SectionLabel>
          <h1 className="text-5xl md:text-6xl font-normal tracking-[-0.035em] leading-[1.02]">
            Drop the stack, keep working.
          </h1>
          <p className="border-t border-foreground/80 pt-5 text-lg leading-relaxed text-ink-2">
            Add PDFs or photos of cards. Each upload becomes a job that converts and reads in the background,
            one job at a time, while you use the rest of the app. Come back here to review and save. Keep this
            browser tab open until jobs finish.
          </p>
        </div>

        <div className="lg:col-span-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-medium">New job</div>
            <Segmented
              label="Card type"
              value={cardType}
              onChange={(v) => setCardType(v as CardType)}
              options={[
                { value: 'auto', label: 'Auto-detect' },
                { value: 'business_card', label: 'Business' },
                { value: 'prospect_card', label: 'Prospect' },
              ]}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="fig-label">Event</span>
              <input className={inputCls} value={eventName} onChange={(e) => setEventName(e.target.value)} placeholder="e.g. Zurich Fair" />
            </label>
            <label className="space-y-1">
              <span className="fig-label">School</span>
              <input className={inputCls} value={schoolName} onChange={(e) => setSchoolName(e.target.value)} placeholder="Optional" />
            </label>
            <label className="space-y-1">
              <span className="fig-label">Event date</span>
              <input type="date" className={inputCls} value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
            </label>
          </div>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}
            className={cn(
              'w-full border border-dashed py-12 flex flex-col items-center gap-2 transition-colors',
              drag ? 'border-primary bg-accent' : 'border-foreground/60 hover:bg-accent/60'
            )}
          >
            <Upload className="h-5 w-5" />
            <span className="text-sm">Drop PDFs or images, or click to add to the queue</span>
            <span className="fig-source">Multi-page PDFs are split into one card per page</span>
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept="application/pdf,image/*,.heic,.heif"
            className="hidden"
            onChange={(e) => add(e.target.files)}
          />
        </div>
      </section>

      <section className="pt-10 pb-14 border-t border-border">
        <SectionLabel n={2}>Jobs</SectionLabel>
        <h2 className="text-4xl tracking-[-0.03em] mt-3 mb-6">{q.jobs.length ? 'Your jobs' : 'No jobs yet'}</h2>

        <ol className="border-t border-foreground/80">
          {q.jobs.map((j, i) => (
            <JobRow
              key={j.id}
              job={j}
              n={q.jobs.length - i}
              open={open === j.id}
              onToggle={() => setOpen(open === j.id ? null : j.id)}
              onCancel={() => q.cancel(j.id)}
              onRemove={() => q.remove(j.id)}
              onRemoveResult={(idx) => q.removeResult(j.id, idx)}
              onSave={() => q.save(j.id)}
              onViewContacts={() => navigate('/contacts')}
            />
          ))}
        </ol>
      </section>
    </div>
  );
};

const JobRow = ({
  job: j, n, open, onToggle, onCancel, onRemove, onRemoveResult, onSave, onViewContacts,
}: {
  job: QueueJob; n: number; open: boolean;
  onToggle: () => void; onCancel: () => void; onRemove: () => void;
  onRemoveResult: (i: number) => void; onSave: () => void; onViewContacts: () => void;
}) => {
  const pct = j.total ? Math.round((j.done / j.total) * 100) : 0;
  const busy = ['queued', 'converting', 'reading', 'saving'].includes(j.status);
  const tags = [j.options.eventName, j.options.schoolName, j.options.eventDate].filter(Boolean).join(', ');
  const btn = 'border border-foreground/80 px-3 py-1.5 text-xs hover:bg-accent disabled:opacity-40';

  return (
    <li className="border-b border-border py-5">
      <div className="grid grid-cols-[2.5rem_1fr] md:grid-cols-[2.5rem_1fr_16rem_auto] gap-x-4 gap-y-3 items-center">
        <span className="font-mono text-xs text-muted-foreground">{String(n).padStart(2, '0')}</span>
        <div className="min-w-0">
          <div className="truncate">{j.name}</div>
          <div className="fig-source truncate">
            {j.fileCount} file{j.fileCount === 1 ? '' : 's'}, {j.options.cardType === 'auto' ? 'auto-detect' : j.options.cardType.replace('_', ' ')}
            {tags ? `, ${tags}` : ''}, {timeAgo(j.createdAt)}
          </div>
        </div>
        <div className="col-start-2 md:col-start-auto space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className={cn('px-2 py-0.5', statusTone(j.status))}>
              {STATUS_LABEL[j.status]}
              {busy && <LoadingDots />}
            </span>
            <span className="font-mono text-muted-foreground" aria-live="polite">
              {j.total ? `${j.done}/${j.total} pages` : ''}
              {j.total > 0 && (j.status === 'reading' || j.status === 'converting') && (
                <span className="ml-2 text-foreground">{pct}%</span>
              )}
            </span>
          </div>
          <div className="h-1 bg-muted">
            <div className="h-full transition-all duration-500" style={{ width: `${j.status === 'saved' || j.status === 'ready' ? 100 : pct}%`, background: j.errors.length && !j.results.length ? 'hsl(var(--destructive))' : 'hsl(var(--series-a))' }} />
          </div>
          <div className="font-mono text-[11px] text-muted-foreground">
            {j.results.length} read{j.errors.length ? `, ${j.errors.length} failed` : ''}
            {j.saved ? `; ${j.saved.saved} saved${j.saved.skipped ? `, ${j.saved.skipped} duplicates skipped` : ''}` : ''}
          </div>
        </div>
        <div className="col-start-2 md:col-start-auto flex flex-wrap gap-2 justify-start md:justify-end">
          {(j.results.length > 0 || j.errors.length > 0) && (
            <button type="button" className={btn} onClick={onToggle} aria-expanded={open}>
              {open ? 'Hide' : 'Review'}
            </button>
          )}
          {j.results.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className={cn(btn, 'inline-flex items-center gap-1.5')}>
                  <Download className="h-3.5 w-3.5" /> Export
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {EXPORT_FORMATS.map((f) => (
                  <DropdownMenuItem
                    key={f.value}
                    onClick={() => {
                      // eslint-disable-next-line @typescript-eslint/no-unused-vars
                      const rows = j.results.map(({ _page, ...c }) => ({ ...c, created_at: new Date(j.createdAt).toISOString() }));
                      toast.success(`Exported ${exportContacts(rows as unknown as ExportContact[], f.value as ExportFormat, j.name)}`);
                    }}
                  >
                    {f.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {j.status === 'ready' && (
            <button type="button" className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground px-3 py-1.5 text-xs hover:opacity-90" onClick={onSave}>
              <Save className="h-3.5 w-3.5" /> Save {j.results.length}
            </button>
          )}
          {j.status === 'saved' && (
            <button type="button" className={cn(btn, 'inline-flex items-center gap-1')} onClick={onViewContacts}>
              Contacts <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          )}
          {busy && j.status !== 'saving' ? (
            <button type="button" className={btn} onClick={onCancel}>Cancel</button>
          ) : (
            <button type="button" className={btn} onClick={onRemove} disabled={j.status === 'saving'}>
              {j.status === 'ready' ? 'Discard' : 'Remove'}
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="mt-4 md:ml-14 overflow-x-auto">
          {j.results.length > 0 && (
            <table className="w-full text-sm border-y border-foreground/80 min-w-[640px]">
              <thead className="text-xs text-muted-foreground bg-card">
                <tr className="border-b border-foreground/80">
                  <th className="text-left font-normal py-2 pl-1 w-12">Page</th>
                  <th className="text-left font-normal py-2">Name</th>
                  <th className="text-left font-normal py-2">Email</th>
                  <th className="text-left font-normal py-2">School or company</th>
                  <th className="text-left font-normal py-2">Country</th>
                  <th className="text-left font-normal py-2">Type</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {j.results.map((c, i) => (
                  <tr key={c._page} className="border-b border-border">
                    <td className="py-2 pl-1 font-mono text-xs text-muted-foreground">{c._page}</td>
                    <td className="py-2">{c.full_name || '-'}</td>
                    <td className="py-2 text-muted-foreground">{c.email || '-'}</td>
                    <td className="py-2">{c.current_school || c.school_name || c.company || '-'}</td>
                    <td className="py-2">{c.country || c.country_of_citizenship || '-'}</td>
                    <td className="py-2 text-muted-foreground">{c.card_type === 'prospect_card' ? 'Prospect' : c.card_type === 'business_card' ? 'Business' : '-'}</td>
                    <td className="py-2 pr-1 text-right">
                      {j.status === 'ready' && (
                        <button type="button" aria-label={`Remove ${c.full_name || 'row'}`} onClick={() => onRemoveResult(i)} className="text-muted-foreground hover:text-destructive">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {j.errors.length > 0 && (
            <ul className="mt-3 space-y-1">
              {j.errors.map((e, i) => (
                <li key={i} className="font-mono text-xs text-destructive">{e.page}: {e.error}</li>
              ))}
            </ul>
          )}
          {j.status === 'ready' && <p className="fig-source mt-3">Remove rows you don't want, then save. You can edit details later in Contacts.</p>}
        </div>
      )}
    </li>
  );
};

export default Queue;

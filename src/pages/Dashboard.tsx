import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Scan, Download, ArrowUpRight } from '@/lib/icons';
import { supabase } from '@/integrations/supabase/client';
import { useProgram } from '@/contexts/ProgramContext';
import { Skeleton } from '@/components/ui/skeleton';
import {
  SectionLabel, Figure, Segmented, DataTable, KpiStrip, UnitMatrix, StackedBar,
  Dumbbell, Columns, Heatmap, SERIES, type UnitItem, type Part, type DumbbellRow,
} from '@/components/folio/Folio';
import { cn } from '@/lib/utils';

type Contact = {
  id: string;
  card_type: string | null;
  created_at: string;
  full_name: string | null;
  email: string | null;
  company: string | null;
  event_name: string | null;
  school_name: string | null;
  current_school: string | null;
  source_user: string | null;
  country: string | null;
  country_of_citizenship: string | null;
};

type RangeKey = '7' | '30' | '90' | 'all';
const RANGE_DAYS: Record<RangeKey, number | null> = { '7': 7, '30': 30, '90': 90, all: null };
const RANGE_LABEL: Record<RangeKey, string> = { '7': 'last 7 days', '30': 'last 30 days', '90': 'last 90 days', all: 'all time' };

type GroupKey = 'all' | 'event' | 'country' | 'type';
type CountrySort = 'name' | 'count' | 'share' | 'last';
type DumbbellSort = 'curr' | 'change' | 'prev';

const MAX_SQUARES = 600;
const DAY = 86_400_000;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const fmtDate = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;
const fmtNum = (n: number) => n.toLocaleString();
const pct = (a: number, b: number) => (b ? (a / b) * 100 : 0);

const eventOf = (c: Contact) => c.event_name?.trim() || 'Untagged';
const countryOf = (c: Contact) => (c.country || c.country_of_citizenship || '').trim() || 'Unknown';
const schoolOf = (c: Contact) => (c.school_name || c.current_school || '').trim();
const typeOf = (c: Contact) =>
  c.card_type === 'business_card' ? 'Business card' : c.card_type === 'prospect_card' ? 'Prospect card' : 'Other';

const firstName = (email: string) => {
  const tok = (email.split('@')[0] || '').split(/[._-]/)[0] || '';
  return tok ? tok[0].toUpperCase() + tok.slice(1) : '';
};

const countBy = (rows: Contact[], key: (c: Contact) => string) => {
  const m = new Map<string, number>();
  for (const c of rows) m.set(key(c), (m.get(key(c)) ?? 0) + 1);
  return Array.from(m.entries()).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
};

const Dashboard = () => {
  const navigate = useNavigate();
  const { currentProgramId } = useProgram();
  const [loading, setLoading] = useState(true);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [email, setEmail] = useState('');
  const [range, setRange] = useState<RangeKey>('30');
  const [group, setGroup] = useState<GroupKey>('all');
  const [cSort, setCSort] = useState<{ key: CountrySort; dir: 1 | -1 }>({ key: 'count', dir: -1 });
  const [dSort, setDSort] = useState<DumbbellSort>('curr');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? ''));
    (async () => {
      setLoading(true);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let query = (supabase as any)
        .from('contacts')
        .select('id, card_type, created_at, full_name, email, company, event_name, school_name, current_school, source_user, country, country_of_citizenship')
        .order('created_at', { ascending: false })
        .limit(5000);
      query = currentProgramId ? query.eq('program_id', currentProgramId) : query.is('program_id', null);
      if (import.meta.env.DEV && window.location.pathname.startsWith('/__preview')) {
        const { makeFixtureContacts } = await import('@/dev/fixtures');
        setContacts(makeFixtureContacts() as Contact[]);
        setLoading(false);
        return;
      }
      const { data, error } = await query;
      if (!error && data) setContacts(data as Contact[]);
      setLoading(false);
    })();
  }, [currentProgramId]);

  const today = startOfDay(new Date());

  const scoped = useMemo(() => {
    const days = RANGE_DAYS[range];
    if (days == null) return contacts;
    const cutoff = addDays(today, -(days - 1));
    return contacts.filter((c) => new Date(c.created_at) >= cutoff);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts, range]);

  /* ---- KPIs ---- */
  const kpi = useMemo(() => {
    const weekStart = addDays(today, -6).getTime();
    const prevStart = addDays(today, -13).getTime();
    let thisWeek = 0, prevWeek = 0;
    for (const c of contacts) {
      const t = new Date(c.created_at).getTime();
      if (t >= weekStart) thisWeek++;
      else if (t >= prevStart) prevWeek++;
    }
    const schools = new Set(scoped.map(schoolOf).filter(Boolean)).size;
    const countries = new Set(scoped.map(countryOf).filter((c) => c !== 'Unknown')).size;
    const events = new Set(scoped.map(eventOf).filter((e) => e !== 'Untagged')).size;
    const delta = prevWeek ? Math.round(((thisWeek - prevWeek) / prevWeek) * 100) : null;
    return { thisWeek, prevWeek, delta, schools, countries, events };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts, scoped]);

  /* ---- Unit matrix ---- */
  const perSquare = Math.max(1, Math.ceil(scoped.length / MAX_SQUARES));
  const units: UnitItem[] = useMemo(() => {
    const weekStart = addDays(today, -6).getTime();
    const key = group === 'event' ? eventOf : group === 'country' ? countryOf : group === 'type' ? typeOf : () => 'All';
    const out: UnitItem[] = [];
    // Sample every Nth contact when there are more than MAX_SQUARES, preserving group mix.
    const sorted = [...scoped].sort((a, b) => key(a).localeCompare(key(b)));
    for (let i = 0; i < sorted.length; i += perSquare) {
      const c = sorted[i];
      out.push({ id: c.id, group: key(c), highlight: new Date(c.created_at).getTime() >= weekStart });
    }
    if (group === 'all') out.sort((a, b) => Number(a.highlight) - Number(b.highlight));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scoped, group, perSquare]);

  /* ---- Composition by event ---- */
  const eventParts: Part[] = useMemo(() => {
    const all = countBy(scoped, eventOf);
    const tagged = all.filter((p) => p.name !== 'Untagged');
    const untagged = all.find((p) => p.name === 'Untagged')?.value ?? 0;
    const top = tagged.slice(0, 4);
    const other = tagged.slice(4).reduce((s, p) => s + p.value, 0) + untagged;
    return other ? [...top, { name: tagged.length > 4 ? 'Other' : 'Untagged', value: other }] : top;
  }, [scoped]);

  /* ---- Countries table ---- */
  const countryRows = useMemo(() => {
    const m = new Map<string, { count: number; last: number }>();
    for (const c of scoped) {
      const k = countryOf(c);
      const t = new Date(c.created_at).getTime();
      const cur = m.get(k) ?? { count: 0, last: 0 };
      m.set(k, { count: cur.count + 1, last: Math.max(cur.last, t) });
    }
    const rows = Array.from(m.entries()).map(([name, v]) => ({ name, count: v.count, share: pct(v.count, scoped.length), last: v.last }));
    const { key, dir } = cSort;
    rows.sort((a, b) => {
      const av = key === 'name' ? a.name : key === 'last' ? a.last : key === 'share' ? a.share : a.count;
      const bv = key === 'name' ? b.name : key === 'last' ? b.last : key === 'share' ? b.share : b.count;
      return (av < bv ? -1 : av > bv ? 1 : 0) * dir;
    });
    return rows.slice(0, 8);
  }, [scoped, cSort]);

  /* ---- Period-over-period by event ---- */
  const periodDays = RANGE_DAYS[range] ?? 30;
  const dumbbell: DumbbellRow[] = useMemo(() => {
    const currStart = addDays(today, -(periodDays - 1)).getTime();
    const prevStart = currStart - periodDays * DAY;
    const m = new Map<string, DumbbellRow>();
    for (const c of contacts) {
      const t = new Date(c.created_at).getTime();
      if (t < prevStart) continue;
      const k = eventOf(c);
      const r = m.get(k) ?? { name: k, prev: 0, curr: 0 };
      if (t >= currStart) r.curr++; else r.prev++;
      m.set(k, r);
    }
    const rows = Array.from(m.values())
      .sort((a, b) => Math.max(b.prev, b.curr) - Math.max(a.prev, a.curr))
      .slice(0, 8);
    rows.sort((a, b) =>
      dSort === 'curr' ? b.curr - a.curr : dSort === 'prev' ? b.prev - a.prev : (b.curr - b.prev) - (a.curr - a.prev)
    );
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts, periodDays, dSort]);

  /* ---- Rhythm ---- */
  const seriesLen = RANGE_DAYS[range] ?? 60;
  const daily = useMemo(() => {
    const counts = new Map<number, number>();
    for (const c of contacts) {
      const k = startOfDay(new Date(c.created_at)).getTime();
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return Array.from({ length: seriesLen }).map((_, i) => {
      const d = addDays(today, i - (seriesLen - 1));
      return { label: fmtDate(d), value: counts.get(d.getTime()) ?? 0 };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts, seriesLen]);

  const heat = useMemo(() => {
    const grid = Array.from({ length: 7 }, () => new Array(24).fill(0) as number[]);
    let max = 0;
    for (const c of scoped) {
      const d = new Date(c.created_at);
      max = Math.max(max, ++grid[d.getDay()][d.getHours()]);
    }
    let peak = { d: 0, h: 0, v: 0 };
    grid.forEach((row, d) => row.forEach((v, h) => { if (v > peak.v) peak = { d, h, v }; }));
    return { grid, max, peak };
  }, [scoped]);

  const recent = contacts.slice(0, 8);
  const name = firstName(email);
  const total = scoped.length;
  const topEvent = eventParts.find((p) => p.name !== 'Other' && p.name !== 'Untagged');
  const topCountry = countryRows.length ? [...countryRows].sort((a, b) => b.count - a.count)[0] : null;
  const biggestGain = [...dumbbell].sort((a, b) => (b.curr - b.prev) - (a.curr - a.prev))[0];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const source = `Source: Prospect Scrap contacts, ${currentProgramId ? 'program workspace' : 'personal workspace'}, n = ${fmtNum(total)}`;

  const sortHeader = (key: CountrySort, label: string, align: 'left' | 'right' = 'right') => (
    <th className={cn('py-2.5 font-normal', align === 'left' ? 'text-left' : 'text-right')}>
      <button
        type="button"
        onClick={() => setCSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'name' ? 1 : -1 }))}
        className="inline-flex items-center gap-1 hover:text-foreground"
        aria-label={`Sort by ${label}`}
      >
        {label}
        <span className="font-mono text-[10px]">{cSort.key === key ? (cSort.dir === 1 ? '↑' : '↓') : '↕'}</span>
      </button>
    </th>
  );

  if (loading) {
    return (
      <div className="max-w-[1440px] mx-auto space-y-8">
        <Skeleton className="h-40 w-2/3" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto">
      {/* Masthead */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-foreground/80">
        <div className="text-sm">
          <span className="font-semibold">Prospect Scrap</span>
          <span className="text-muted-foreground"> | Recruitment analytics</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Segmented
            label="Date range"
            value={range}
            onChange={(v) => setRange(v as RangeKey)}
            options={[
              { value: '7', label: '7d' },
              { value: '30', label: '30d' },
              { value: '90', label: '90d' },
              { value: 'all', label: 'All' },
            ]}
          />
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 border border-foreground/80 px-3 py-1.5 text-xs hover:bg-accent"
          >
            <Download className="h-3.5 w-3.5" /> Export PDF
          </button>
          <button
            type="button"
            onClick={() => navigate('/scan')}
            className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground px-3 py-1.5 text-xs hover:opacity-90"
          >
            <Scan className="h-3.5 w-3.5" /> Scan cards
          </button>
        </div>
      </div>

      {/* 01 Overview */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-x-12 gap-y-10 pt-8 pb-12">
        <div className="lg:col-span-5 space-y-6">
          <SectionLabel n={1}>Overview</SectionLabel>
          <h1 className="text-5xl md:text-6xl xl:text-7xl font-normal tracking-[-0.035em] leading-[1.02]">
            {total === 0
              ? `${name ? `${name}, n` : 'N'}o prospects yet.`
              : `${fmtNum(total)} prospect${total === 1 ? '' : 's'} captured${kpi.events ? ` across ${kpi.events} event${kpi.events === 1 ? '' : 's'}` : ''}.`}
          </h1>
          <div className="border-t border-foreground/80 pt-5 text-lg leading-relaxed text-ink-2">
            {total === 0 ? (
              <p>Scan a business card or prospect card to start building your pipeline. Every card you capture appears here as a square in the matrix.</p>
            ) : (
              <p>
                {name ? `${name}, here` : 'Here'} is your pipeline for the {RANGE_LABEL[range]}.{' '}
                {kpi.thisWeek} card{kpi.thisWeek === 1 ? ' was' : 's were'} scanned this week
                {kpi.delta != null ? `, ${kpi.delta >= 0 ? 'up' : 'down'} ${Math.abs(kpi.delta)}% on the week before` : ''}.
                {topEvent ? ` ${topEvent.name} is your largest source, with ${Math.round(pct(topEvent.value, total))}% of contacts.` : ''}
                {topCountry && topCountry.name !== 'Unknown' ? ` Most prospects come from ${topCountry.name}.` : ''}
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-7">
          <Figure
            id="01"
            caption={`Unit matrix of ${fmtNum(total)} contacts${perSquare > 1 ? `, one square per ${perSquare} contacts` : ''}; select a grouping to disaggregate.${group === 'all' ? ' Violet squares were scanned in the last 7 days.' : ''}`}
            source={source}
            table={
              <DataTable
                head={['Group', 'Contacts', 'Share']}
                rows={countBy(scoped, group === 'event' ? eventOf : group === 'country' ? countryOf : group === 'type' ? typeOf : () => 'All contacts').map((r) => [r.name, r.value, `${pct(r.value, total).toFixed(1)} %`])}
              />
            }
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-medium">Unit matrix, one square per {perSquare > 1 ? `${perSquare} contacts` : 'contact'}</div>
              <Segmented
                label="Group squares by"
                value={group}
                onChange={(v) => setGroup(v as GroupKey)}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'event', label: 'Event' },
                  { value: 'country', label: 'Country' },
                  { value: 'type', label: 'Card type' },
                ]}
              />
            </div>
            <div className="min-h-[220px]">
              {total === 0 ? (
                <div className="h-[220px] flex items-center justify-center text-sm text-muted-foreground border border-dashed border-border">
                  No contacts in this range.
                </div>
              ) : (
                <UnitMatrix items={units} grouped={group !== 'all'} perSquare={perSquare} />
              )}
            </div>
          </Figure>
        </div>
      </section>

      <KpiStrip
        items={[
          { value: fmtNum(total), label: `contacts captured, ${RANGE_LABEL[range]}` },
          {
            value: fmtNum(kpi.thisWeek),
            label: 'cards scanned in the last 7 days',
            note:
              kpi.delta == null ? (
                <span className="text-muted-foreground">no scans the week before</span>
              ) : (
                <span style={{ color: kpi.delta >= 0 ? 'hsl(var(--primary))' : SERIES[1] }}>
                  {kpi.delta >= 0 ? '↑' : '↓'} {Math.abs(kpi.delta)}% vs prior week ({kpi.prevWeek})
                </span>
              ),
          },
          { value: fmtNum(kpi.schools), label: 'distinct schools represented' },
          { value: fmtNum(kpi.countries), label: 'countries of origin or citizenship' },
        ]}
      />

      {/* 02 Composition */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-x-12 gap-y-10 py-14 border-t border-border mt-12">
        <div className="space-y-12 lg:pr-12 lg:border-r border-border">
          <Figure
            id="02A"
            caption={`Share of ${fmtNum(total)} contacts by event, top four events plus everything else.`}
            source={source}
            table={<DataTable head={['Event', 'Contacts', 'Share']} rows={eventParts.map((p) => [p.name, p.value, `${pct(p.value, total).toFixed(1)} %`])} />}
          >
            <h3 className="text-2xl tracking-tight">Composition by event (100% stacked bar)</h3>
            {total ? <StackedBar parts={eventParts} /> : <p className="text-sm text-muted-foreground">No data yet.</p>}
          </Figure>

          <Figure
            id="02B"
            caption="Contacts by country of origin or citizenship; select a column header to sort."
            source={source}
          >
            <h3 className="text-2xl tracking-tight">Sortable country breakdown</h3>
            <table className="w-full text-sm border-y border-foreground/80">
              <thead className="text-xs text-muted-foreground bg-card">
                <tr className="border-b border-foreground/80">
                  {sortHeader('name', 'Country', 'left')}
                  {sortHeader('count', 'Contacts')}
                  {sortHeader('share', 'Share of total')}
                  {sortHeader('last', 'Last scan')}
                </tr>
              </thead>
              <tbody>
                {countryRows.map((r) => (
                  <tr key={r.name} className="border-b border-border hover:bg-accent/60 transition-colors">
                    <td className="py-2.5 pl-1">{r.name}</td>
                    <td className="py-2.5 text-right tabular">{r.count}</td>
                    <td className="py-2.5 text-right">
                      <span className="inline-flex items-center gap-2 justify-end">
                        <span className="w-14 h-1 bg-series-neutral relative hidden sm:inline-block">
                          <span className="absolute inset-y-0 left-0" style={{ width: `${r.share}%`, background: SERIES[0] }} />
                        </span>
                        <span className="tabular w-14">{r.share.toFixed(1)} %</span>
                      </span>
                    </td>
                    <td className="py-2.5 text-right pr-1 tabular text-muted-foreground">{fmtDate(new Date(r.last))}</td>
                  </tr>
                ))}
                {countryRows.length === 0 && (
                  <tr><td colSpan={4} className="py-6 text-center text-muted-foreground">No data yet.</td></tr>
                )}
              </tbody>
            </table>
          </Figure>
        </div>

        <div className="space-y-6">
          <SectionLabel n={2}>Stacked bar and table</SectionLabel>
          <h2 className="text-4xl md:text-5xl tracking-[-0.03em] leading-[1.05] pb-6 border-b border-foreground/80">
            Where the pipeline comes from.
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-[15px] leading-relaxed text-ink-2">
            <p>
              The stacked bar splits every contact in the {RANGE_LABEL[range]} by the event it was scanned at.
              {topEvent ? ` ${topEvent.name} leads with ${topEvent.value} contact${topEvent.value === 1 ? '' : 's'}.` : ' Tag scans with an event name to see this split.'}
            </p>
            <p>
              The country table shows where prospects are from. Sort by share to find your strongest markets, or by last scan to spot markets going quiet.
              {topCountry && topCountry.name !== 'Unknown' ? ` ${topCountry.name} accounts for ${topCountry.share.toFixed(1)}% of contacts.` : ''}
            </p>
          </div>
        </div>
      </section>

      {/* 03 Momentum */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-x-12 gap-y-10 py-14 border-t border-border">
        <div className="space-y-6 lg:pr-12 lg:border-r border-border">
          <SectionLabel n={3}>Dumbbell comparison</SectionLabel>
          <h2 className="text-4xl md:text-5xl tracking-[-0.03em] leading-[1.05] pb-6 border-b border-foreground/80">
            Which events are gaining momentum.
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-[15px] leading-relaxed text-ink-2">
            <p>
              Each row compares contacts from the previous {periodDays} days (hollow circle) with the latest {periodDays} days (filled dot).
              Violet lines show growth, vermilion lines show decline.
            </p>
            <p>
              {biggestGain && biggestGain.curr > biggestGain.prev
                ? `${biggestGain.name} grew the most, from ${biggestGain.prev} to ${biggestGain.curr} contacts.`
                : 'No event has grown period over period yet.'}{' '}
              Use the sort controls to reorder by latest period, change, or starting point.
            </p>
          </div>
        </div>

        <Figure
          id="03"
          caption={`Contacts per event, previous ${periodDays} days vs latest ${periodDays} days.`}
          source={source}
          table={<DataTable head={['Event', `Prev ${periodDays}d`, `Latest ${periodDays}d`, 'Change']} rows={dumbbell.map((r) => [r.name, r.prev, r.curr, r.curr - r.prev])} />}
        >
          <div className="text-sm font-medium">Contacts by event, period over period</div>
          <Segmented
            label="Sort events"
            value={dSort}
            onChange={(v) => setDSort(v as DumbbellSort)}
            options={[
              { value: 'curr', label: 'By latest' },
              { value: 'change', label: 'By change' },
              { value: 'prev', label: 'By previous' },
            ]}
          />
          {dumbbell.length ? (
            <Dumbbell rows={dumbbell} prevLabel={`Prev ${periodDays}d`} currLabel={`Latest ${periodDays}d`} />
          ) : (
            <p className="text-sm text-muted-foreground py-8">Not enough history yet.</p>
          )}
        </Figure>
      </section>

      {/* 04 Rhythm */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-x-12 gap-y-10 py-14 border-t border-border">
        <Figure
          id="04A"
          caption={`Cards scanned per day, ${seriesLen} days ending today.`}
          source={source}
          className="lg:pr-12 lg:border-r border-border"
          table={<DataTable head={['Day', 'Scans']} rows={daily.filter((d) => d.value).map((d) => [d.label, d.value])} />}
        >
          <SectionLabel n={4}>Rhythm</SectionLabel>
          <h3 className="text-2xl tracking-tight">Daily scan volume</h3>
          <Columns data={daily} />
        </Figure>

        <Figure
          id="04B"
          caption={
            heat.peak.v
              ? `Scans by weekday and hour; busiest slot is ${DAYS[heat.peak.d]} around ${heat.peak.h}:00.`
              : 'Scans by weekday and hour.'
          }
          source={source}
        >
          <div className="eyebrow">&nbsp;</div>
          <h3 className="text-2xl tracking-tight">When cards get scanned</h3>
          <Heatmap grid={heat.grid} max={heat.max} />
        </Figure>
      </section>

      {/* 05 Recent */}
      <section className="py-14 border-t border-border">
        <div className="flex items-end justify-between gap-4 mb-6">
          <div className="space-y-3">
            <SectionLabel n={5}>Latest records</SectionLabel>
            <h2 className="text-4xl tracking-[-0.03em]">Recent contacts</h2>
          </div>
          <button
            type="button"
            onClick={() => navigate('/contacts')}
            className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            View all <ArrowUpRight className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-y border-foreground/80 min-w-[640px]">
            <thead className="text-xs text-muted-foreground bg-card">
              <tr className="border-b border-foreground/80">
                <th className="text-left font-normal py-2.5 pl-1">Name</th>
                <th className="text-left font-normal py-2.5">Email</th>
                <th className="text-left font-normal py-2.5">School or company</th>
                <th className="text-left font-normal py-2.5">Event</th>
                <th className="text-right font-normal py-2.5 pr-1">Scanned</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((c) => (
                <tr key={c.id} className="border-b border-border hover:bg-accent/60 transition-colors">
                  <td className="py-2.5 pl-1">{c.full_name || '-'}</td>
                  <td className="py-2.5 text-muted-foreground">{c.email || '-'}</td>
                  <td className="py-2.5">{schoolOf(c) || c.company || '-'}</td>
                  <td className="py-2.5 text-muted-foreground">{c.event_name || '-'}</td>
                  <td className="py-2.5 pr-1 text-right tabular text-muted-foreground">{fmtDate(new Date(c.created_at))}</td>
                </tr>
              ))}
              {recent.length === 0 && (
                <tr><td colSpan={5} className="py-8 text-center text-muted-foreground">No contacts yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export default Dashboard;

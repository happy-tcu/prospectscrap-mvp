import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend, BarChart, Bar,
} from 'recharts';
import {
  Users, CreditCard, GraduationCap, TrendingUp, TrendingDown,
  ArrowUpRight, Scan, Calendar, Building2, Trophy, Globe, Download,
} from '@/lib/icons';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { supabase } from '@/integrations/supabase/client';
import { useProgram } from '@/contexts/ProgramContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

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

const BLUE = '#4880FF';
const GREEN = '#00B69B';
const PURPLE = '#6226EF';
const ORANGE = '#FFA756';

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const fmtDate = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
};
const firstName = (email: string) => {
  if (!email) return 'there';
  const local = email.split('@')[0] || '';
  const tok = local.split(/[._-]/)[0] || local;
  return tok ? tok[0].toUpperCase() + tok.slice(1) : 'there';
};

const Dashboard = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [range, setRange] = useState<RangeKey>('30');
  const [email, setEmail] = useState<string>('');
  const { currentProgramId } = useProgram();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? ''));
    (async () => {
      setLoading(true);
      let query = (supabase as any)
        .from('contacts')
        .select('id, card_type, created_at, full_name, email, company, event_name, school_name, current_school, source_user, country, country_of_citizenship')
        .order('created_at', { ascending: false })
        .limit(5000);
      if (currentProgramId) {
        query = query.eq('program_id', currentProgramId);
      } else {
        query = query.is('program_id', null);
      }
      const { data, error } = await query;
      if (!error && data) setContacts(data as Contact[]);
      setLoading(false);
    })();
  }, [currentProgramId]);

  const scoped = useMemo(() => {
    const days = RANGE_DAYS[range];
    if (days == null) return contacts;
    const cutoff = addDays(startOfDay(new Date()), -(days - 1));
    return contacts.filter((c) => new Date(c.created_at) >= cutoff);
  }, [contacts, range]);

  const stats = useMemo(() => {
    const today = startOfDay(new Date());
    const weekStart = addDays(today, -6);
    const prevWeekStart = addDays(today, -13);
    const prevWeekEnd = addDays(today, -7);
    const isTs = (s: string) => new Date(s);
    const inRange = (s: string, a: Date, b: Date) => {
      const t = isTs(s);
      return t >= a && t <= b;
    };
    const total = contacts.length;
    const today_ = contacts.filter((c) => startOfDay(isTs(c.created_at)).getTime() === today.getTime()).length;
    const thisWeek = contacts.filter((c) => inRange(c.created_at, weekStart, addDays(today, 1))).length;
    const prevWeek = contacts.filter((c) => inRange(c.created_at, prevWeekStart, prevWeekEnd)).length;
    const weekDelta = prevWeek === 0 ? (thisWeek > 0 ? 100 : 0) : Math.round(((thisWeek - prevWeek) / prevWeek) * 100);
    const business = contacts.filter((c) => c.card_type === 'business_card').length;
    const prospect = contacts.filter((c) => c.card_type === 'prospect_card').length;
    return { total, today_, thisWeek, weekDelta, business, prospect };
  }, [contacts]);

  const seriesLen = range === '7' ? 7 : range === '30' ? 30 : range === '90' ? 90 : 14;
  const dailySeries = useMemo(() => {
    const today = startOfDay(new Date());
    const days = Array.from({ length: seriesLen }).map((_, i) => addDays(today, i - (seriesLen - 1)));
    return days.map((d) => {
      const count = contacts.filter((c) => startOfDay(new Date(c.created_at)).getTime() === d.getTime()).length;
      return { date: fmtDate(d), count };
    });
  }, [contacts, seriesLen]);

  const topBy = (key: keyof Contact, n = 5) => {
    const counts = new Map<string, number>();
    for (const c of scoped) {
      const v = (c[key] as string | null)?.trim();
      if (!v) continue;
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, n);
  };

  const topEvents = useMemo(() => topBy('event_name'), [scoped]);
  const topSchools = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of scoped) {
      const v = (c.school_name || c.current_school || '').trim();
      if (!v) continue;
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [scoped]);
  const topCounselors = useMemo(() => topBy('source_user'), [scoped]);

  const topCountries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of scoped) {
      const v = (c.country || c.country_of_citizenship || '').trim();
      if (!v) continue;
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [scoped]);

  // 7 × 24 heatmap: [dayOfWeek][hourOfDay]
  const heatmap = useMemo(() => {
    const grid: number[][] = Array.from({ length: 7 }, () => new Array(24).fill(0));
    let max = 0;
    for (const c of scoped) {
      const d = new Date(c.created_at);
      const v = ++grid[d.getDay()][d.getHours()];
      if (v > max) max = v;
    }
    return { grid, max };
  }, [scoped]);

  const handleExportPdf = () => window.print();

  const weekdaySeries = useMemo(() => {
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const counts = new Array(7).fill(0);
    for (const c of scoped) counts[new Date(c.created_at).getDay()]++;
    return names.map((n, i) => ({ day: n, count: counts[i] }));
  }, [scoped]);

  const typeSplit = useMemo(
    () => [
      { name: 'Business', value: stats.business, color: BLUE },
      { name: 'Prospect', value: stats.prospect, color: PURPLE },
    ],
    [stats.business, stats.prospect]
  );

  const recent = contacts.slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Hero */}
      <div
        className="relative overflow-hidden rounded-2xl p-6 md:p-8 text-white shadow-card"
        style={{
          background:
            'linear-gradient(135deg, #0B1430 0%, #1b2447 55%, #2b1b5b 100%)',
        }}
      >
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(500px 240px at 0% 0%, rgba(72,128,255,0.35), transparent 60%), radial-gradient(400px 220px at 100% 100%, rgba(98,38,239,0.30), transparent 60%)',
          }}
        />
        <div className="relative flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
          <div className="space-y-2 min-w-0">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 backdrop-blur-sm px-3 py-1 text-xs font-semibold">
              <span className="h-1.5 w-1.5 rounded-full bg-[#00B69B]" />
              Dashboard
            </div>
            <h1 className="text-white text-3xl md:text-4xl font-bold tracking-tight">
              {greeting()}, {firstName(email)}.
            </h1>
            <p className="text-white/70 text-sm md:text-base max-w-xl">
              {loading
                ? 'Loading your scan history…'
                : stats.total === 0
                ? 'No contacts yet — hit "New scan" to add the first one.'
                : `You've captured ${stats.total.toLocaleString()} contact${stats.total === 1 ? '' : 's'} so far. Here's how the last ${range === 'all' ? 'few months' : range + ' days'} have been.`}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap print:hidden">
            <ToggleGroup
              type="single"
              size="sm"
              value={range}
              onValueChange={(v) => v && setRange(v as RangeKey)}
              className="rounded-lg border border-white/20 bg-white/5 backdrop-blur-sm p-1"
            >
              {(['7', '30', '90', 'all'] as const).map((k) => (
                <ToggleGroupItem
                  key={k}
                  value={k}
                  className="text-xs h-7 px-3 text-white/70 data-[state=on]:bg-white data-[state=on]:text-[#0B1430]"
                >
                  {k === 'all' ? 'All' : `${k}d`}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Button
              onClick={handleExportPdf}
              variant="outline"
              size="sm"
              className="gap-2 bg-white/5 border-white/20 text-white hover:bg-white/10 hover:text-white"
            >
              <Download className="h-4 w-4" />
              <span className="hidden sm:inline">Export PDF</span>
            </Button>
            <Button onClick={() => navigate('/scan')} size="sm" className="gap-2 bg-white text-[#0B1430] hover:bg-white/90">
              <Scan className="h-4 w-4" />
              New scan
            </Button>
          </div>
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Total contacts"
          value={loading ? null : stats.total}
          icon={<Users className="h-5 w-5" style={{ color: BLUE }} />}
          tint="rgba(72,128,255,0.12)"
          trend={null}
        />
        <StatCard
          label="This week"
          value={loading ? null : stats.thisWeek}
          icon={<TrendingUp className="h-5 w-5" style={{ color: GREEN }} />}
          tint="rgba(0,182,155,0.12)"
          trend={
            loading
              ? null
              : {
                  value: `${stats.weekDelta >= 0 ? '+' : ''}${stats.weekDelta}%`,
                  positive: stats.weekDelta >= 0,
                  label: 'vs last week',
                }
          }
        />
        <StatCard
          label="Business cards"
          value={loading ? null : stats.business}
          icon={<CreditCard className="h-5 w-5" style={{ color: BLUE }} />}
          tint="rgba(72,128,255,0.12)"
          trend={null}
        />
        <StatCard
          label="Prospect cards"
          value={loading ? null : stats.prospect}
          icon={<GraduationCap className="h-5 w-5" style={{ color: PURPLE }} />}
          tint="rgba(98,38,239,0.12)"
          trend={null}
        />
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2 rounded-2xl shadow-card border-border/60">
          <CardHeader className="pb-2 flex-row items-center justify-between">
            <CardTitle className="text-base">
              Contacts scanned — last {seriesLen} days
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-64 w-full" />
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={dailySeries} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="blueFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={BLUE} stopOpacity={0.35} />
                        <stop offset="100%" stopColor={BLUE} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 12, fill: '#7E7E7E' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 12, fill: '#7E7E7E' }}
                      axisLine={false}
                      tickLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: 12,
                        border: '1px solid #E0E0E0',
                        boxShadow: '0 4px 20px rgba(0,0,0,0.05)',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="count"
                      stroke={BLUE}
                      strokeWidth={2}
                      fill="url(#blueFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl shadow-card border-border/60">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Card type split</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-64 w-full" />
            ) : stats.total === 0 ? (
              <div className="h-64 flex items-center justify-center text-sm text-muted-foreground">
                No contacts yet.
              </div>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={typeSplit}
                      innerRadius={55}
                      outerRadius={85}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {typeSplit.map((e, i) => (
                        <Cell key={i} fill={e.color} />
                      ))}
                    </Pie>
                    <Legend
                      verticalAlign="bottom"
                      iconType="circle"
                      wrapperStyle={{ fontSize: 12 }}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: 12,
                        border: '1px solid #E0E0E0',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Top-N lists + weekday bar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <TopList
          title="Top events"
          icon={<Calendar className="h-4 w-4" style={{ color: BLUE }} />}
          rows={topEvents}
          color={BLUE}
          emptyLabel="No event tags yet"
        />
        <TopList
          title="Top schools"
          icon={<Building2 className="h-4 w-4" style={{ color: PURPLE }} />}
          rows={topSchools}
          color={PURPLE}
          emptyLabel="No schools captured yet"
        />
        <Card className="rounded-2xl shadow-card border-border/60">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Activity by weekday</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-48 w-full" />
            ) : (
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weekdaySeries} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <XAxis
                      dataKey="day"
                      tick={{ fontSize: 12, fill: '#7E7E7E' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 12, fill: '#7E7E7E' }}
                      axisLine={false}
                      tickLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip
                      contentStyle={{ borderRadius: 12, border: '1px solid #E0E0E0' }}
                      cursor={{ fill: 'rgba(72,128,255,0.08)' }}
                    />
                    <Bar dataKey="count" fill={GREEN} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Heatmap + top countries */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2 rounded-2xl shadow-card border-border/60">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Scan activity — 24h × 7d</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-48 w-full" />
            ) : (
              <Heatmap grid={heatmap.grid} max={heatmap.max} />
            )}
          </CardContent>
        </Card>
        <TopList
          title="Top countries"
          icon={<Globe className="h-4 w-4" style={{ color: GREEN }} />}
          rows={topCountries}
          color={GREEN}
          emptyLabel="No countries captured yet"
        />
      </div>

      {topCounselors.length > 0 && (
        <TopList
          title="Top counselors (by scans)"
          icon={<Trophy className="h-4 w-4" style={{ color: ORANGE }} />}
          rows={topCounselors}
          color={ORANGE}
          emptyLabel=""
        />
      )}

      {/* Recent contacts */}
      <Card className="rounded-2xl shadow-card border-border/60">
        <CardHeader className="pb-2 flex-row items-center justify-between">
          <CardTitle className="text-base">Recent contacts</CardTitle>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/contacts')}
            className="gap-1 text-primary"
          >
            View all
            <ArrowUpRight className="h-4 w-4" />
          </Button>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : recent.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              No contacts yet — hit <span className="font-medium text-foreground">New scan</span> to add the first one.
            </div>
          ) : (
            <div className="divide-y divide-border">
              {recent.map((c) => (
                <div key={c.id} className="flex items-center justify-between py-3 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{c.full_name || '—'}</div>
                    <div className="text-muted-foreground truncate">
                      {c.email || c.company || c.event_name || ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className="rounded-full px-2.5 py-0.5 text-xs font-medium"
                      style={{
                        backgroundColor:
                          c.card_type === 'prospect_card' ? 'rgba(98,38,239,0.12)' : 'rgba(72,128,255,0.12)',
                        color: c.card_type === 'prospect_card' ? PURPLE : BLUE,
                      }}
                    >
                      {c.card_type === 'prospect_card' ? 'Prospect' : 'Business'}
                    </span>
                    <span className="text-xs text-muted-foreground w-16 text-right">
                      {new Date(c.created_at).toLocaleDateString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

type StatCardProps = {
  label: string;
  value: number | null;
  icon: React.ReactNode;
  tint: string;
  trend: { value: string; positive: boolean; label: string } | null;
};

const StatCard = ({ label, value, icon, tint, trend }: StatCardProps) => (
  <Card className="rounded-2xl shadow-card border-border/60">
    <CardContent className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm text-muted-foreground font-semibold">{label}</div>
          <div className="mt-2 text-3xl font-bold tracking-tight">
            {value == null ? <Skeleton className="h-8 w-20" /> : value.toLocaleString()}
          </div>
          {trend && (
            <div className="mt-2 flex items-center gap-1 text-xs font-medium">
              {trend.positive ? (
                <TrendingUp className="h-3.5 w-3.5 text-success" />
              ) : (
                <TrendingDown className="h-3.5 w-3.5 text-destructive" />
              )}
              <span className={trend.positive ? 'text-success' : 'text-destructive'}>{trend.value}</span>
              <span className="text-muted-foreground">{trend.label}</span>
            </div>
          )}
        </div>
        <div
          className="h-12 w-12 rounded-xl flex items-center justify-center shrink-0"
          style={{ backgroundColor: tint }}
        >
          {icon}
        </div>
      </div>
    </CardContent>
  </Card>
);

type TopListProps = {
  title: string;
  icon: React.ReactNode;
  rows: Array<{ name: string; count: number }>;
  color: string;
  emptyLabel: string;
};

const TopList = ({ title, icon, rows, color, emptyLabel }: TopListProps) => {
  const max = rows.length ? rows[0].count : 1;
  return (
    <Card className="rounded-2xl shadow-card border-border/60">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <span
            className="h-7 w-7 rounded-lg flex items-center justify-center"
            style={{ backgroundColor: `${color}1F` }}
          >
            {icon}
          </span>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            {emptyLabel}
          </div>
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.name} className="text-sm">
                <div className="flex items-center justify-between gap-3 mb-1">
                  <span className="truncate font-medium">{r.name}</span>
                  <span className="text-muted-foreground tabular-nums">{r.count}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(6, (r.count / max) * 100)}%`,
                      backgroundColor: color,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
};

type HeatmapProps = { grid: number[][]; max: number };

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOUR_LABELS = ['12a', '3a', '6a', '9a', '12p', '3p', '6p', '9p'];

const Heatmap = ({ grid, max }: HeatmapProps) => {
  if (max === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-sm text-muted-foreground">
        No activity in this range.
      </div>
    );
  }
  return (
    <div className="overflow-x-auto">
      <div className="inline-grid gap-1" style={{ gridTemplateColumns: 'auto repeat(24, minmax(14px, 1fr))' }}>
        <div />
        {Array.from({ length: 24 }).map((_, h) => (
          <div key={h} className="text-[10px] text-muted-foreground text-center">
            {h % 3 === 0 ? HOUR_LABELS[h / 3] : ''}
          </div>
        ))}
        {DAY_LABELS.map((label, day) => (
          <>
            <div key={`${label}-l`} className="text-xs text-muted-foreground pr-2 flex items-center">
              {label}
            </div>
            {grid[day].map((v, h) => {
              const alpha = v === 0 ? 0 : 0.15 + 0.85 * (v / max);
              return (
                <div
                  key={`${day}-${h}`}
                  title={`${label} ${h}:00 — ${v} scan${v === 1 ? '' : 's'}`}
                  className="h-5 rounded-[3px] border border-border/40"
                  style={{
                    backgroundColor: v === 0 ? 'hsl(var(--muted))' : `rgba(72,128,255,${alpha})`,
                  }}
                />
              );
            })}
          </>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2 text-[10px] text-muted-foreground">
        <span>Less</span>
        {[0, 0.25, 0.5, 0.75, 1].map((a) => (
          <div
            key={a}
            className="h-3 w-5 rounded-[2px] border border-border/40"
            style={{ backgroundColor: a === 0 ? 'hsl(var(--muted))' : `rgba(72,128,255,${0.15 + 0.85 * a})` }}
          />
        ))}
        <span>More</span>
        <span className="ml-auto">Peak: {max} scan{max === 1 ? '' : 's'}/hr</span>
      </div>
    </div>
  );
};

export default Dashboard;

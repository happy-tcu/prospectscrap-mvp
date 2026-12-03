import { useMemo, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/* Folio editorial primitives: section labels, figure captions, segmented
   controls, data-table toggles and lightweight SVG/HTML charts. */

export const SERIES = [
  'hsl(var(--series-a))',
  'hsl(var(--series-b))',
  'hsl(var(--series-c))',
  'hsl(var(--foreground))',
];
export const NEUTRAL = 'hsl(var(--neutral-data))';

export const SectionLabel = ({ n, children }: { n: number; children: ReactNode }) => (
  <div className="eyebrow">
    {String(n).padStart(2, '0')} / {children}
  </div>
);

export const Figure = ({
  id,
  caption,
  source,
  table,
  children,
  className,
}: {
  id: string;
  caption: string;
  source: string;
  table?: ReactNode;
  children: ReactNode;
  className?: string;
}) => {
  const [open, setOpen] = useState(false);
  return (
    <figure className={cn('space-y-4', className)}>
      {children}
      <figcaption className="border-t border-border pt-3 space-y-1">
        <div className="fig-label">Fig. {id}</div>
        <p className="fig-caption">{caption}</p>
        <p className="fig-source">{source}</p>
      </figcaption>
      {table && (
        <div>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="border border-foreground/80 px-3 py-1.5 text-xs hover:bg-foreground hover:text-background transition-colors"
          >
            {open ? 'Hide data table ↑' : 'Show data table ↓'}
          </button>
          {open && <div className="mt-3">{table}</div>}
        </div>
      )}
    </figure>
  );
};

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex border border-foreground/80">
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'px-3 py-1.5 text-xs transition-colors',
            i > 0 && 'border-l border-foreground/80',
            value === o.value ? 'bg-foreground text-background' : 'hover:bg-accent'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const DataTable = ({ head, rows }: { head: string[]; rows: (string | number)[][] }) => (
  <table className="w-full text-xs border-t border-foreground/80">
    <thead>
      <tr className="border-b border-border">
        {head.map((h, i) => (
          <th key={h} className={cn('py-2 font-normal text-muted-foreground', i === 0 ? 'text-left' : 'text-right')}>
            {h}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {rows.map((r, ri) => (
        <tr key={ri} className="border-b border-border">
          {r.map((c, ci) => (
            <td key={ci} className={cn('py-1.5', ci === 0 ? 'text-left' : 'text-right')}>
              {c}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
);

/* ---------- KPI strip ---------- */

export type Kpi = { value: string; label: string; note?: ReactNode };

export const KpiStrip = ({ items }: { items: Kpi[] }) => (
  <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-foreground/80">
    {items.map((k, i) => (
      <div
        key={k.label}
        className={cn(
          'py-5 pr-4 border-b border-border lg:border-b-0',
          i > 0 && 'lg:border-l lg:pl-6',
          i % 2 === 1 && 'border-l pl-4 lg:pl-6'
        )}
      >
        <div className="text-5xl md:text-6xl font-light tracking-tight tabular leading-none">{k.value}</div>
        <div className="mt-3 text-xs text-muted-foreground leading-relaxed">{k.label}</div>
        {k.note && <div className="mt-1 text-xs">{k.note}</div>}
      </div>
    ))}
  </div>
);

/* ---------- Unit matrix: one square per contact ---------- */

export type UnitItem = { id: string; group: string; highlight?: boolean };

export const UnitMatrix = ({
  items,
  grouped,
  perSquare,
}: {
  items: UnitItem[];
  grouped: boolean;
  perSquare: number;
}) => {
  const groups = useMemo(() => {
    const m = new Map<string, UnitItem[]>();
    for (const it of items) {
      const arr = m.get(it.group) ?? [];
      arr.push(it);
      m.set(it.group, arr);
    }
    const sorted = Array.from(m.entries()).sort((a, b) => b[1].length - a[1].length);
    const top = sorted.slice(0, 4);
    const rest = sorted.slice(4).flatMap(([, v]) => v);
    if (rest.length) top.push(['Other', rest]);
    return top;
  }, [items]);

  const size = items.length < 150 ? 16 : items.length < 400 ? 12 : 9;
  const square = (it: UnitItem, color: string) => (
    <span
      key={it.id}
      className="inline-block transition-colors duration-500"
      style={{ background: color, width: size, height: size }}
    />
  );

  if (!grouped) {
    return (
      <div className="flex flex-wrap gap-[2px]" aria-hidden>
        {items.map((it) => square(it, it.highlight ? SERIES[0] : 'hsl(var(--ink-2))'))}
      </div>
    );
  }
  return (
    <div className="space-y-3" aria-hidden>
      {groups.map(([name, arr], gi) => {
        const color = name === 'Other' ? NEUTRAL : SERIES[gi % SERIES.length];
        return (
          <div key={name} className="grid grid-cols-[minmax(0,9rem)_1fr] gap-3 items-start">
            <div className="text-xs leading-tight">
              <div className="truncate" title={name}>{name}</div>
              <div className="font-mono text-[11px] text-muted-foreground">{arr.length * perSquare}</div>
            </div>
            <div className="flex flex-wrap gap-[2px]">{arr.map((it) => square(it, color))}</div>
          </div>
        );
      })}
    </div>
  );
};

/* ---------- 100% stacked bar with leader labels ---------- */

export type Part = { name: string; value: number };

export const StackedBar = ({ parts }: { parts: Part[] }) => {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div>
      <div className="flex text-[11px] text-muted-foreground h-10 items-end">
        {parts.map((p) => (
          <div key={p.name} style={{ width: `${(p.value / total) * 100}%` }} className="min-w-0 relative h-full">
            <span className="absolute bottom-2 left-0 truncate max-w-full pr-1" title={p.name}>{p.name}</span>
            <span className="absolute bottom-0 left-2 w-px h-2 bg-muted-foreground/60" />
          </div>
        ))}
      </div>
      <div className="flex h-11">
        {parts.map((p, i) => {
          const pct = (p.value / total) * 100;
          const isOther = p.name === 'Other' || p.name === 'Untagged';
          const bg = isOther ? NEUTRAL : SERIES[i % SERIES.length];
          const light = i % SERIES.length === 3 && !isOther;
          return (
            <div
              key={p.name}
              title={`${p.name}: ${p.value} (${pct.toFixed(1)}%)`}
              className="flex items-center px-1.5 font-mono text-[11px] transition-all duration-700 overflow-hidden"
              style={{ width: `${pct}%`, background: bg, color: light ? 'hsl(var(--background))' : 'hsl(var(--foreground))' }}
            >
              {pct >= 7 ? `${Math.round(pct)} %` : ''}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ---------- Dumbbell: previous vs current period ---------- */

export type DumbbellRow = { name: string; prev: number; curr: number };

export const Dumbbell = ({ rows, prevLabel, currLabel }: { rows: DumbbellRow[]; prevLabel: string; currLabel: string }) => {
  const max = Math.max(1, ...rows.flatMap((r) => [r.prev, r.curr]));
  const ticks = 5;
  const step = Math.max(1, Math.ceil(max / ticks));
  const top = step * ticks;
  const x = (v: number) => (v / top) * 100;
  return (
    <div>
      <div className="flex items-center gap-4 text-[11px] text-muted-foreground mb-3 pl-[38%]">
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full border-[1.5px] border-foreground" /> {prevLabel}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: SERIES[0] }} /> {currLabel}
        </span>
      </div>
      <div className="space-y-0">
        {rows.map((r) => {
          const delta = r.curr - r.prev;
          const up = delta >= 0;
          const lo = Math.min(r.prev, r.curr);
          const hi = Math.max(r.prev, r.curr);
          return (
            <div key={r.name} className="grid grid-cols-[38%_1fr_3.5rem] items-center h-9">
              <div className="text-xs truncate pr-3" title={r.name}>{r.name}</div>
              <div className="relative h-full">
                <div
                  className="absolute top-1/2 h-[2px] -translate-y-1/2 transition-all duration-700"
                  style={{ left: `${x(lo)}%`, width: `${x(hi) - x(lo)}%`, background: up ? SERIES[0] : SERIES[1] }}
                />
                <span
                  className="absolute top-1/2 w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-foreground bg-background transition-all duration-700"
                  style={{ left: `${x(r.prev)}%` }}
                  title={`${prevLabel}: ${r.prev}`}
                />
                <span
                  className="absolute top-1/2 w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-700"
                  style={{ left: `${x(r.curr)}%`, background: up ? SERIES[0] : SERIES[1] }}
                  title={`${currLabel}: ${r.curr}`}
                />
              </div>
              <div className="text-right font-mono text-xs" style={{ color: up ? 'hsl(var(--primary))' : SERIES[1] }}>
                {up ? '+' : '−'}{Math.abs(delta)}
              </div>
            </div>
          );
        })}
      </div>
      <div className="grid grid-cols-[38%_1fr_3.5rem] mt-1">
        <div />
        <div className="relative h-5 border-t border-border">
          {Array.from({ length: ticks + 1 }).map((_, i) => (
            <span
              key={i}
              className="absolute top-1 -translate-x-1/2 font-mono text-[10px] text-muted-foreground"
              style={{ left: `${(i / ticks) * 100}%` }}
            >
              {i * step}
            </span>
          ))}
        </div>
        <div />
      </div>
    </div>
  );
};

/* ---------- Daily columns ---------- */

export const Columns = ({ data }: { data: { label: string; value: number }[] }) => {
  const max = Math.max(1, ...data.map((d) => d.value));
  const every = Math.ceil(data.length / 8);
  return (
    <div>
      <div className="flex items-end gap-[2px] h-40 border-b border-foreground/80">
        {data.map((d) => (
          <div
            key={d.label}
            className="flex-1 min-w-0 transition-all duration-700 hover:opacity-70"
            style={{ height: `${(d.value / max) * 100}%`, background: d.value ? SERIES[0] : 'transparent' }}
            title={`${d.label}: ${d.value}`}
          />
        ))}
      </div>
      <div className="flex gap-[2px] mt-1">
        {data.map((d, i) => (
          <div key={d.label} className="flex-1 min-w-0 font-mono text-[10px] text-muted-foreground overflow-visible whitespace-nowrap">
            {i % every === 0 ? d.label : ''}
          </div>
        ))}
      </div>
    </div>
  );
};

/* ---------- Weekday x hour heatmap ---------- */

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const Heatmap = ({ grid, max }: { grid: number[][]; max: number }) => (
  <div className="overflow-x-auto">
    <div className="min-w-[520px]">
      {grid.map((row, d) => (
        <div key={d} className="flex items-center gap-[2px] mb-[2px]">
          <div className="w-9 font-mono text-[10px] text-muted-foreground">{DAYS[d]}</div>
          {row.map((v, h) => (
            <div
              key={h}
              className="flex-1 h-5"
              style={{
                background: v === 0 ? 'hsl(var(--muted))' : SERIES[0],
                opacity: v === 0 ? 1 : 0.2 + 0.8 * (v / Math.max(1, max)),
              }}
              title={`${DAYS[d]} ${h}:00, ${v} scan${v === 1 ? '' : 's'}`}
            />
          ))}
        </div>
      ))}
      <div className="flex gap-[2px] pl-9">
        {Array.from({ length: 24 }).map((_, h) => (
          <div key={h} className="flex-1 font-mono text-[10px] text-muted-foreground">
            {h % 6 === 0 ? `${h}h` : ''}
          </div>
        ))}
      </div>
    </div>
  </div>
);

// Month range: quick presets plus a calendar popover (click a start month, then an end month).
// Replaces <input type="month">, which Safari and Firefox show as a plain text field.
import { useEffect, useRef, useState } from 'react';
import { monthOf } from '../src/core/summary.ts';
import { LOCALE } from './dates.ts';

export type Range = { from: string; to: string }; // YYYY-MM, inclusive

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
/** n months before the current one. Months may start on payday, so from that day on the current month is the next calendar one. */
const monthsAgo = (n: number, startDay: number) => {
  const t = new Date();
  const [y, m] = monthOf(`${ym(t)}-${String(t.getDate()).padStart(2, '0')}`, startDay).split('-').map(Number);
  return ym(new Date(y!, m! - 1 - n, 1));
};
const shortMonths = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(LOCALE, { month: 'short' }));
export const fmtMonth = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString(LOCALE, { month: 'short', year: 'numeric' });

/** The label for a range; one month is named once. */
export const fmtRange = (r: Range) => r.from === r.to ? fmtMonth(r.from) : `${fmtMonth(r.from)} – ${fmtMonth(r.to)}`;

const last = (n: number) => (startDay: number): Range => ({ from: monthsAgo(n - 1, startDay), to: monthsAgo(0, startDay) });
export const PRESETS: { id: string; label: string; title: string; range: (startDay: number) => Range }[] = [
  { id: 'mtd', label: 'MTD', title: 'This month so far', range: last(1) },
  { id: '1m', label: '1M', title: 'The last full month', range: (d) => ({ from: monthsAgo(1, d), to: monthsAgo(1, d) }) },
  { id: '3m', label: '3M', title: 'This month and the 2 before it', range: last(3) },
  { id: '6m', label: '6M', title: 'This month and the 5 before it', range: last(6) },
  { id: '12m', label: '12M', title: 'This month and the 11 before it', range: last(12) },
];
export const defaultRange = PRESETS.find((p) => p.id === '6m')!.range;

export function MonthRange({ value, startDay, onChange }: { value: Range; startDay: number; onChange: (r: Range) => void }) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Number(value.to.slice(0, 4)));
  const [start, setStart] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector('.popover')?.scrollIntoView({ block: 'nearest' });
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) { setOpen(false); setStart(null); } };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setStart(null); } };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const active = PRESETS.find((p) => { const r = p.range(startDay); return r.from === value.from && r.to === value.to; })?.id;
  const now = monthsAgo(0, startDay);
  const pick = (m: string) => {
    if (!start) { setStart(m); return; }
    const [from, to] = start <= m ? [start, m] : [m, start];
    onChange({ from, to });
    setStart(null);
    setOpen(false);
  };
  const lo = start ? (hover && hover < start ? hover : start) : value.from;
  const hi = start ? (hover && hover > start ? hover : start) : value.to;

  return (
    <div className="range" ref={box}>
      <div className="segmented" role="group" aria-label="Period">
        {PRESETS.map((p) => <button key={p.id} className={active === p.id ? 'on' : ''} aria-pressed={active === p.id} title={p.title} onClick={() => onChange(p.range(startDay))}>{p.label}</button>)}
      </div>
      <button className={`range-button${active ? '' : ' on'}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => { setOpen(!open); setYear(Number(value.to.slice(0, 4))); }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2.5" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
        {fmtRange(value)}
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label="Choose months">
          <div className="pop-head">
            <button aria-label="Previous year" onClick={() => setYear(year - 1)}>‹</button>
            <b>{year}</b>
            <button aria-label="Next year" onClick={() => setYear(year + 1)} disabled={year >= Number(now.slice(0, 4))}>›</button>
          </div>
          <div className="months" onMouseLeave={() => setHover(null)}>
            {shortMonths.map((label, i) => {
              const m = `${year}-${String(i + 1).padStart(2, '0')}`;
              const cls = [m >= lo && m <= hi ? 'in' : '', m === lo || m === hi ? 'edge' : '', m === now ? 'now' : ''].join(' ');
              return <button key={m} className={cls} disabled={m > now} onMouseEnter={() => setHover(m)} onClick={() => pick(m)}>{label}</button>;
            })}
          </div>
          <p className="muted pop-hint">{start ? 'Now pick the last month.' : 'Pick the first month.'}</p>
        </div>
      )}
    </div>
  );
}

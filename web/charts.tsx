// Small SVG charts drawn at their real pixel width (text never scales), with a hover readout. No chart library.
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** The element's content width in CSS pixels. */
export function useWidth<E extends HTMLElement>(fallback: number) {
  const ref = useRef<E>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((m) => m * p >= v) ?? 10) * p;
}

/** A round step (1, 2, 2.5 or 5 times a power of ten) at least as large as `raw`. */
export function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= raw) ?? 10) * p;
}

/** A bar from the baseline to the value, rounded only at the data end. */
function barPath(x: number, base: number, val: number, w: number) {
  const h = Math.abs(base - val);
  if (h < 0.5) return '';
  const r = Math.min(4, w / 2, h);
  if (val <= base) return `M${x},${base}V${val + r}Q${x},${val} ${x + r},${val}H${x + w - r}Q${x + w},${val} ${x + w},${val + r}V${base}Z`;
  return `M${x},${base}V${val - r}Q${x},${val} ${x + r},${val}H${x + w - r}Q${x + w},${val} ${x + w},${val - r}V${base}Z`;
}

export interface Series { key: string; label: string; color: string }
export interface Row { label: string; values: Record<string, number | null>; title?: string }

/**
 * Grouped bars per row, optionally lines on the same scale (same unit, one axis) and a dashed reference value.
 * `format` formats a value for the tooltip, `tick` for the axis.
 */
export function BarLineChart({ rows, bars, line, reference, format, tick, height = 240, extra }: {
  rows: Row[]; bars: Series[]; line?: Series | Series[]; reference?: { value: number; label: string };
  format: (v: number) => string; tick: (v: number) => string; height?: number;
  extra?: (row: Row) => ReactNode;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(640);
  const lines = line ? [line].flat() : [];
  const [hover, setHover] = useState<number | null>(null);
  const W = Math.max(260, width), H = height, L = 50, R = 8, B = 26, T = 14;
  const all = rows.flatMap((r) => [...bars, ...lines].map((s) => r.values[s.key] ?? 0)).concat(reference ? [reference.value] : []);
  const lo = Math.min(0, ...all), hi = Math.max(0, ...all);
  const step = niceStep((hi - lo) / 4 || 1);
  const min = Math.floor(lo / step) * step, max = Math.max(Math.ceil(hi / step) * step, min + step);
  const y = (v: number) => T + (H - T - B) * (1 - (v - min) / (max - min));
  const gw = (W - L - R) / Math.max(rows.length, 1);
  const bw = bars.length ? Math.max(3, Math.min(18, (gw * 0.66 - (bars.length - 1) * 2) / bars.length)) : 0;
  const cx = (i: number) => L + i * gw + gw / 2;
  const every = Math.ceil(52 / gw);
  const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step);
  const hr = hover === null ? null : rows[hover]!;

  return (
    <div className="chart" ref={ref}>
      <div className="legend">
        {bars.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}
        {lines.map((l) => <span key={l.key}><i className="line" style={{ background: l.color }} />{l.label}</span>)}
        {reference && <span><i className="dash" />{reference.label}</span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} onMouseLeave={() => setHover(null)} role="img" aria-label={[...bars, ...lines].map((s) => s.label).join(', ')}>
        {ticks.map((t) => <g key={t}><line className="grid" x1={L} x2={W - R} y1={y(t)} y2={y(t)} /><text x={L - 8} y={y(t) + 3.5} textAnchor="end">{tick(t)}</text></g>)}
        {hover !== null && <rect className="hover-col" x={L + hover * gw} y={T} width={gw} height={H - T - B} rx={6} />}
        {rows.map((r, i) => {
          const x0 = cx(i) - (bars.length * bw + (bars.length - 1) * 2) / 2;
          return (
            <g key={i}>
              {bars.map((s, j) => <path key={s.key} d={barPath(x0 + j * (bw + 2), y(0), y(r.values[s.key] ?? 0), bw)} fill={s.color} />)}
              {(rows.length - 1 - i) % every === 0 && <text x={cx(i)} y={H - 8} textAnchor="middle">{r.label}</text>}
            </g>
          );
        })}
        <line className="base" x1={L} x2={W - R} y1={y(0)} y2={y(0)} />
        {reference && <line className="ref" x1={L} x2={W - R} y1={y(reference.value)} y2={y(reference.value)} />}
        {lines.map((l) => {
          const pts = rows.map((r, i) => (r.values[l.key] == null ? null : [cx(i), y(r.values[l.key]!)] as const));
          return (
            <g key={l.key}>
              <path d={pts.reduce((d, p, i) => (p ? `${d}${d && pts[i - 1] ? 'L' : 'M'}${p[0]},${p[1]}` : d), '')} fill="none" stroke={l.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {pts.map((p, i) => p && (gw >= 10 || hover === i) && <circle key={i} cx={p[0]} cy={p[1]} r={hover === i ? 5 : 3.5} fill={l.color} stroke="var(--surface-solid)" strokeWidth={2} />)}
            </g>
          );
        })}
        {rows.map((_, i) => <rect key={i} x={L + i * gw} y={0} width={gw} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />)}
      </svg>
      {hr && (
        <div className="tip" style={{ left: Math.min(Math.max(cx(hover!), 90), W - 90) }}>
          <b>{hr.title ?? hr.label}</b>
          {[...bars, ...lines].map((s) => <div key={s.key}><span><i style={{ background: s.color }} />{s.label}</span><span>{hr.values[s.key] == null ? '–' : format(hr.values[s.key]!)}</span></div>)}
          {extra?.(hr)}
        </div>
      )}
    </div>
  );
}

/** Labelled horizontal bars. With `diverging`, bars grow left (negative) or right (positive) from a centre line. */
export function BarList({ items, format, diverging, empty }: {
  items: { id: string; label: string; value: number; color?: string; sub?: string }[];
  format: (v: number) => string; diverging?: boolean; empty?: string;
}) {
  if (items.length === 0) return <p className="muted">{empty}</p>;
  const max = Math.max(...items.map((i) => Math.abs(i.value)), 1);
  return (
    <ul className={`barlist${diverging ? ' diverging' : ''}`}>
      {items.map((i) => {
        const share = `${(Math.abs(i.value) / max) * (diverging ? 50 : 100)}%`;
        const color = i.color ?? (diverging ? (i.value < 0 ? 'var(--neg)' : 'var(--pos)') : 'var(--accent)');
        return (
          <li key={i.id} title={`${i.label}: ${format(i.value)}`}>
            <span className="bl-label">{i.label}{i.sub && <small>{i.sub}</small>}</span>
            <span className="bl-track">
              <span className="bl-bar" style={diverging
                ? { width: share, background: color, left: i.value < 0 ? `calc(50% - max(${share}, 3px))` : '50%' }
                : { width: share, background: color }} />
            </span>
            <span className={`bl-value${diverging ? (i.value < 0 ? ' neg' : ' pos') : ''}`}>{format(i.value)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** A ring of shares with 2px gaps, the total in the middle. */
export function Donut({ items, format, centre, caption, onHover, active }: {
  items: { id: string; value: number; color: string }[]; format: (v: number) => string; centre: string; caption: string;
  onHover?: (id: string | null) => void; active?: string | null;
}) {
  const total = items.reduce((n, i) => n + i.value, 0) || 1;
  const S = 200, r = 84, w = 22, c = S / 2, gap = items.length > 1 ? 0.012 : 0;
  let a = -Math.PI / 2;
  const arcs = items.map((i) => {
    const sweep = (i.value / total) * Math.PI * 2;
    const a0 = a + gap, a1 = a + sweep - gap;
    a += sweep;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (ang: number, rad: number) => `${c + rad * Math.cos(ang)},${c + rad * Math.sin(ang)}`;
    const d = a1 <= a0 ? '' : `M${p(a0, r)}A${r},${r} 0 ${large} 1 ${p(a1, r)}L${p(a1, r - w)}A${r - w},${r - w} 0 ${large} 0 ${p(a0, r - w)}Z`;
    return { ...i, d };
  });
  return (
    <svg className="donut" viewBox={`0 0 ${S} ${S}`} role="img" aria-label={`${caption}: ${format(total)}`}>
      {arcs.map((x) => <path key={x.id} d={x.d} fill={x.color} opacity={active && active !== x.id ? 0.3 : 1} onMouseEnter={() => onHover?.(x.id)} onMouseLeave={() => onHover?.(null)} />)}
      <text x={c} y={c - 4} textAnchor="middle" className="donut-value">{centre}</text>
      <text x={c} y={c + 16} textAnchor="middle" className="donut-caption">{caption}</text>
    </svg>
  );
}

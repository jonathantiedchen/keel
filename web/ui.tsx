import type { ReactNode } from 'react';
import { mask } from './privacy.ts';
import { blocks, inline } from './richText.ts';
// Hues for a soft tint with coloured initials (style.css mixes them for each theme).
const AVATAR_HUES = ['#6f86ad', '#9d8fbf', '#6fa3a8', '#7ea68f', '#c4a275', '#c98a8a', '#8790b8', '#8a94a3'];
/** A round mark with initials, coloured from the name so the same merchant or security always looks the same. */
export function Avatar({ name }: { name: string }) {
  const clean = name.replace(/[^\p{L}\p{N} ]/gu, ' ').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  const initials = (words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? '?').slice(0, 2)).toUpperCase();
  return <span className="avatar" aria-hidden="true" style={{ '--hue': hue(name) } as React.CSSProperties}>{initials}</span>;
}

/** A muted colour that always belongs to the same name: a merchant, a security or a category. */
export function hue(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_HUES[h % AVATAR_HUES.length]!;
}

/** A progress ring with the percentage in the middle. */
export function Ring({ share, color = 'var(--accent)', size = 72, label }: { share: number; color?: string; size?: number; label: string }) {
  const done = Math.max(0, Math.min(1, share)), r = 26, c = 2 * Math.PI * r;
  return (
    <svg className="ring" viewBox="0 0 64 64" width={size} height={size} role="img" aria-label={`${label}: ${Math.round(done * 100)} %`}>
      <circle cx="32" cy="32" r={r} className="ring-track" />
      <circle cx="32" cy="32" r={r} className="ring-fill" style={{ stroke: color }} strokeDasharray={`${done * c} ${c}`} transform="rotate(-90 32 32)" />
      <text x="32" y="36.5" textAnchor="middle">{Math.round(done * 100)}%</text>
    </svg>
  );
}

/** An AI answer with its lists, tables and bold text. Digits are masked piece by piece, after reading the formatting: masks can look like Markdown. */
export function RichText({ text, sources = [] }: { text: string; sources?: { title: string; url: string }[] }) {
  const line = (t: string) => inline(t).map((x, i) => x.as === 'b' ? <b key={i}>{mask(x.text)}</b> : x.as === 'code' ? <code key={i}>{mask(x.text)}</code>
    : x.as === 'cite' ? (sources[Number(x.text) - 1] ? <a key={i} className="cite" href={sources[Number(x.text) - 1]!.url} title={sources[Number(x.text) - 1]!.title} target="_blank" rel="noreferrer">{x.text}</a> : `[${x.text}]`) : mask(x.text));
  return <div className="rich">{blocks(text).map((b, i) => {
    if (b.kind === 'p') return <p key={i}>{line(b.text)}</p>;
    if (b.kind === 'h') return <p key={i}><b>{line(b.text)}</b></p>;
    if (b.kind === 'table') return (
      <div key={i} className="table-scroll"><table>
        <thead><tr>{b.head.map((c, k) => <th key={k}>{line(c)}</th>)}</tr></thead>
        <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{line(c)}</td>)}</tr>)}</tbody>
      </table></div>);
    const items = b.items.map((t, k) => <li key={k}>{line(t)}</li>);
    return b.kind === 'ul' ? <ul key={i}>{items}</ul> : <ol key={i} start={b.start}>{items}</ol>;
  })}</div>;
}

/** One setting on one line: what it is on the left, its control on the right. `group` when the control is more than one field. */
export function SetRow({ title, text, group, children }: { title: string; text?: ReactNode; group?: true; children?: ReactNode }) {
  const Row = group ? 'div' : 'label';
  return <Row className="set-row"><span><b>{title}</b>{text && <small>{text}</small>}</span>{children}</Row>;
}

/** A setting that needs more than one line. It stays mounted while closed, so what you typed survives. */
export function Fold({ title, text, state, children }: { title: string; text?: string; state?: ReactNode; children: ReactNode }) {
  return <details className="fold"><summary className="set-row"><span><b>{title}</b>{text && <small>{text}</small>}</span>{state && <small className="fold-state">{state}</small>}</summary><div className="fold-body">{children}</div></details>;
}

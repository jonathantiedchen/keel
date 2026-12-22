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

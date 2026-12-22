// Hide amounts: while on, every number Intl.NumberFormat writes (money, totals, chart axes) and every digit in the
// AI's text shows as random characters, so someone looking at the screen cannot read them. Remembered in this browser.
const KEY = 'keel.private';
let on = (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })();
const CHARS = '#*?%&@$X';
const seen = new Map<string, string>(); // the same text keeps the same mask, so values do not flicker on re-render

/** Each digit as a random character; separators, signs and currency stay so the layout keeps its shape. */
export function mask(text: string): string {
  if (!on) return text;
  let m = seen.get(text);
  if (m === undefined) {
    m = text.replace(/\d/g, () => CHARS[Math.floor(Math.random() * CHARS.length)]!);
    if (seen.size > 5000) seen.clear();
    seen.set(text, m);
  }
  return m;
}

export const isPrivate = () => on;
export function setPrivate(value: boolean): void {
  on = value;
  document.documentElement.classList.toggle('private', on);
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* not remembered: fine */ }
}

// format is a getter returning a bound function (ECMA-402); wrapping it covers formatMoney and every other formatter.
const desc = Object.getOwnPropertyDescriptor(Intl.NumberFormat.prototype, 'format')!;
Object.defineProperty(Intl.NumberFormat.prototype, 'format', {
  ...desc,
  get(this: Intl.NumberFormat) { const f = desc.get!.call(this) as (n: number | bigint | string) => string; return on ? (n: number | bigint | string) => mask(f(n)) : f; },
});
document.documentElement.classList.toggle('private', on);

/** The text of every text node under root, so roll() can tell afterwards which ones the switch changed. */
export function snapshot(root: Node): Map<Text, string> {
  const texts = new Map<Text, string>();
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) texts.set(n as Text, n.nodeValue ?? '');
  return texts;
}

const ROLLING = new RegExp(`[0-9${CHARS.replace(/[$*?]/g, '\\$&')}]`);
/** Changed numbers spin through random digits and settle left to right, like a slot counter. Call before paint. */
export function roll(before: Map<Text, string>, ms = 550): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const items = [...before].flatMap(([node, old]) => {
    const final = node.nodeValue ?? '';
    return node.isConnected && final !== old && ROLLING.test(final) ? [{ node, final, shown: final }] : [];
  });
  if (!items.length) return;
  const startAt = performance.now();
  const frame = (now: number) => {
    const t = Math.min(1, (now - startAt) / ms);
    for (const it of items) {
      if (it.node.nodeValue !== it.shown) continue; // React wrote a newer value meanwhile: leave it alone
      const len = it.final.length;
      it.shown = t >= 1 ? it.final : [...it.final].map((c, i) => (ROLLING.test(c) && t < 0.35 + 0.65 * (i + 1) / len ? String(Math.floor(Math.random() * 10)) : c)).join('');
      it.node.nodeValue = it.shown;
    }
    if (t < 1) requestAnimationFrame(frame);
  };
  frame(startAt);
}

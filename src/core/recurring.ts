// Recurring payments and income found in the bookings: the same merchant, a steady rhythm and a steady amount.
// Nothing is stored; it is worked out from the last 15 months each time.
import type { Db } from './db.ts';
import { merchantOf } from './ledger.ts';
import { included, paired } from './excluded.ts';

export type Cadence = 'weekly' | 'monthly' | 'quarterly' | 'yearly';
const CADENCES: { name: Cadence; days: number; perMonth: number }[] = [
  { name: 'weekly', days: 7, perMonth: 52 / 12 },
  { name: 'monthly', days: 30.44, perMonth: 1 },
  { name: 'quarterly', days: 91.3, perMonth: 1 / 3 },
  { name: 'yearly', days: 365.25, perMonth: 1 / 12 },
];
const CADENCE_DAYS = Object.fromEntries(CADENCES.map((c) => [c.name, c.days])) as Record<Cadence, number>;

export interface Recurring {
  name: string; category: string | null; cadence: Cadence;
  amount: number; currency: string; // the latest booking, negative for money out
  monthly: number; // the latest amount spread over one month
  count: number; last: string; next: string;
  previous: number | null; // the amount before a change of more than 5 % in the last three months
}

const DAY = 86_400_000;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const h = s.length >> 1; return s.length % 2 ? s[h]! : (s[h - 1]! + s[h]!) / 2; };
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + Math.round(n) * DAY).toISOString().slice(0, 10);

/** The days a payment is expected from today to `end`. One not booked yet (at most one period late, or recurring() drops it) is expected today. */
export function dueDays(r: Recurring, today: string, end: string): string[] {
  const days: string[] = [];
  for (let k = 0, day = r.next; day <= end; day = addDays(r.next, ++k * CADENCE_DAYS[r.cadence])) days.push(day < today ? today : day);
  return days;
}

export function recurring(db: Db, today = new Date().toISOString().slice(0, 10)): Recurring[] {
  const rows = db.prepare(`SELECT t.booked_on AS day, t.amount_minor AS amount, t.currency, t.counterparty AS cp, t.description AS ds, c.name AS category
    FROM transactions t JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id
    WHERE a.kind = 'bank' AND ${included()} AND NOT ${paired()} AND (c.kind IS NULL OR c.kind != 'transfer') AND t.amount_minor != 0
      AND t.booked_on >= date(?, '-15 months') AND t.booked_on <= ?
    ORDER BY t.booked_on`).all(today, today) as { day: string; amount: number; currency: string; cp: string; ds: string; category: string | null }[];

  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const name = merchantOf(r.cp || r.ds);
    if (!name) continue;
    const key = `${name.toLowerCase()}\u001f${r.currency}\u001f${r.amount < 0 ? 'out' : 'in'}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }

  const found: Recurring[] = [];
  for (const g of groups.values()) {
    // Several bookings on one day (a split payment) count as one.
    const days = [...new Set(g.map((r) => r.day))];
    if (days.length < 2) continue;
    const gaps = days.slice(1).map((d, i) => (Date.parse(d) - Date.parse(days[i]!)) / DAY);
    const gap = median(gaps);
    const c = CADENCES.find((x) => Math.abs(gap - x.days) <= x.days * 0.2);
    if (!c || days.length < (c.name === 'yearly' ? 2 : 3)) continue;
    // A steady rhythm: most gaps near the cadence (a skipped month is fine, one gap may be odd).
    const steady = gaps.filter((x) => { const k = Math.max(1, Math.round(x / c.days)); return Math.abs(x - k * c.days) <= c.days * 0.25; }).length;
    if (steady < gaps.length - 1 || steady < gaps.length * 0.75) continue;
    // A steady amount: most bookings within 20 % of the typical one (rules out groceries and fuel).
    const amounts = g.map((r) => r.amount), typical = median(amounts);
    if (amounts.filter((a) => Math.abs(a - typical) <= Math.abs(typical) * 0.2).length < amounts.length * 0.75) continue;
    const last = days.at(-1)!;
    const next = addDays(last, gap);
    // Stopped: overdue by more than half a period (and a few days for weekends and bank holidays).
    if (Date.parse(today) - Date.parse(next) > (c.days / 2 + 5) * DAY) continue;
    const onDay = (d: string) => g.filter((r) => r.day === d).reduce((n, r) => n + r.amount, 0);
    const latest = onDay(last);
    // A price change in the last three months: the amount before it.
    const changed = days.findLast((d) => Math.abs(onDay(d) - latest) > Math.abs(latest) * 0.05); // smaller moves are exchange rates on card charges
    const lastRow = g.at(-1)!;
    found.push({
      name: merchantOf(lastRow.cp || lastRow.ds), category: lastRow.category, cadence: c.name,
      amount: latest, currency: lastRow.currency, monthly: Math.round(latest * c.perMonth),
      count: days.length, last, next, previous: changed && Date.parse(last) - Date.parse(changed) <= 100 * DAY ? onDay(changed) : null,
    });
  }
  // Money out first, then money in; largest first within each.
  return found.sort((a, b) => (a.monthly < 0 === b.monthly < 0 ? Math.abs(b.monthly) - Math.abs(a.monthly) : a.monthly - b.monthly));
}

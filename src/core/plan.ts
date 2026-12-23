// The planner's facts: where cash is heading in the next weeks, where net worth starts and the pace it grows at,
// and how last month went. All in the net worth currency. Nothing here moves money or changes bookings.
import { z } from 'zod';
import type { Db } from './db.ts';
import { fxConverter } from './fxrates.ts';
import { listManual } from './manual.ts';
import { netWorth, netWorthHistory } from './networth.ts';
import type { Assumptions, Start } from './projection.ts';
import { CADENCE_DAYS, recurring } from './recurring.ts';
import { cashFlow, monthBounds, monthOf, monthStartDay, type MonthSummary } from './summary.ts';
import { EXCLUDED } from './excluded.ts';

const DAY = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(day) + Math.round(n) * DAY).toISOString().slice(0, 10);
const shiftMonth = (m: string, n: number) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const median = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const h = s.length >> 1; return Math.round(s.length % 2 ? s[h]! : (s[h - 1]! + s[h]!) / 2); };
const active = (m: MonthSummary) => m.income !== 0 || m.spending !== 0;

export interface Forecast {
  start: number; // bank cash today
  everyday: number; // typical monthly spending that is not a regular payment, spread evenly over the days
  days: { day: string; balance: number }[];
  events: { day: string; name: string; amount: number }[]; // regular payments and income expected
  low: { day: string; balance: number };
}
export interface MonthReview {
  month: string; income: number; spending: number; leftOver: number; invested: number;
  typical: { income: number; spending: number; leftOver: number } | null; // the median of the six months before
  worth: { from: string; to: string; change: number } | null; // from the recorded daily figures
  priceChanges: { name: string; amount: number; previous: number; currency: string }[];
}
export const scenarioSchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  saved: z.number().int().min(-1e12).max(1e12), invested: z.number().int().min(-1e12).max(1e12),
  rate: z.number().min(-0.5).max(0.5), years: z.number().int().min(1).max(60),
  oneOff: z.object({ amount: z.number().int().min(-1e13).max(1e13), year: z.number().min(0).max(60) }).nullable(),
});
export type Scenario = z.infer<typeof scenarioSchema>;
export interface PlanFacts {
  currency: string; start: Start; pace: Assumptions; months: number; // complete months the pace is the median of
  birthYear: number | null; // to mark the person's own age group; set by the person
  peers: { ages: string; median: number; yours: boolean }[]; // median net worth by age group; empty without an exchange rate
  scenario: Scenario | null; forecast: Forecast | null; review: MonthReview | null;
}

/** Bank cash day by day: today's balances, minus everyday spending, plus and minus the regular payments when they are due. */
export function cashForecast(db: Db, currency: string, typicalSpending: number, today: string, horizon = 90): Forecast | null {
  const fx = fxConverter(db);
  const balances = db.prepare(`SELECT balance_minor AS amount, balance_currency AS currency FROM accounts
    WHERE kind = 'bank' AND id NOT IN ${EXCLUDED} AND balance_minor IS NOT NULL AND balance_currency IS NOT NULL`).all() as { amount: number; currency: string }[];
  if (!balances.length) return null;
  const start = Math.round(balances.reduce((n, b) => n + (b.currency === currency ? b.amount : fx(b.amount, b.currency, currency, today) ?? 0), 0));
  const end = addDays(today, horizon);
  const regular = recurring(db, today).filter((r) => r.currency === currency);
  const events: Forecast['events'] = [];
  for (const r of regular) {
    // A payment not booked yet (at most one period late, or recurring() drops it) is expected today.
    for (let k = 0, day = r.next; day <= end; day = addDays(r.next, ++k * CADENCE_DAYS[r.cadence])) events.push({ day: day < today ? today : day, name: r.name, amount: r.amount });
  }
  events.sort((a, b) => a.day.localeCompare(b.day));
  const regularOut = -regular.filter((r) => r.monthly < 0).reduce((n, r) => n + r.monthly, 0);
  const everyday = Math.max(0, typicalSpending - regularOut);
  const days: Forecast['days'] = [];
  let balance = start;
  for (let i = 0; i <= horizon; i++) {
    const day = addDays(today, i);
    if (i > 0) balance -= everyday / 30.44;
    for (const e of events) if (e.day === day) balance += e.amount;
    days.push({ day, balance: Math.round(balance) });
  }
  const low = days.reduce((a, b) => (b.balance < a.balance ? b : a));
  return { start, everyday, days, events, low };
}

/** Last complete month against the six before it. */
export function monthReview(db: Db, rows: MonthSummary[], month: string, currency: string): MonthReview | null {
  const m = rows.at(-1);
  if (!m || m.month !== month || !active(m)) return null;
  const before = rows.slice(0, -1).filter(active);
  const [from, to] = monthBounds(m.month, m.month, monthStartDay(db));
  const hist = netWorthHistory(db).filter((d) => d.currency === currency && d.day <= to);
  const a = hist.findLast((d) => d.day < from) ?? hist.find((d) => d.day >= from), b = hist.at(-1);
  return {
    month: m.month, income: m.income, spending: m.spending, leftOver: m.leftOver, invested: m.invested,
    typical: before.length ? { income: median(before.map((x) => x.income)), spending: median(before.map((x) => x.spending)), leftOver: median(before.map((x) => x.leftOver)) } : null,
    worth: a && b && a.day < b.day && b.day >= from ? { from: a.day, to: b.day, change: b.total - a.total } : null,
    priceChanges: recurring(db, to).filter((r) => r.previous !== null && r.last >= from)
      .map((r) => ({ name: r.name, amount: r.amount, previous: r.previous!, currency: r.currency })),
  };
}

// Median household net wealth in Germany by age of the household's highest earner, in euros: Bundesbank household wealth
// survey (PHF) 2023, table appendix of the Monthly Report April 2025, table 2. Replace when the next survey is out.
const PEER_MEDIANS: [from: number, to: number, eur: number][] = [[16, 24, 13_000], [25, 34, 19_100], [35, 44, 75_100], [45, 54, 156_200], [55, 64, 255_900], [65, 74, 211_900], [75, Infinity, 149_400]];

function peers(fx: ReturnType<typeof fxConverter>, currency: string, age: number | null, today: string): PlanFacts['peers'] {
  return PEER_MEDIANS.flatMap(([from, to, eur]) => {
    const median = fx(eur * 100, 'EUR', currency, today);
    return median === null ? [] : [{ ages: to === Infinity ? `${from}+` : `${from}–${to}`, median: Math.round(median), yours: age !== null && age >= from && age <= to }];
  });
}

export function planFacts(db: Db, today = new Date().toISOString().slice(0, 10)): PlanFacts {
  const w = netWorth(db), currency = w.currency, fx = fxConverter(db);
  const pensions = listManual(db).filter((m) => m.kind === 'pension')
    .reduce((n, m) => n + (m.currency === currency ? m.value : Math.round(fx(m.value, m.currency, currency, today) ?? 0)), 0);
  const growing = w.investments.total + w.metals.total + pensions;
  const last = shiftMonth(monthOf(today, monthStartDay(db)), -1);
  const rows = cashFlow(db, shiftMonth(last, -6), last, currency); // the review month and the six before it
  const recent = rows.filter((r) => r.month > shiftMonth(last, -6) && active(r)); // the pace: the last six complete months
  const stored = db.prepare(`SELECT value FROM settings WHERE key = 'plan_scenario'`).get() as { value: string } | undefined;
  const parsed = stored ? scenarioSchema.safeParse(JSON.parse(stored.value)) : null;
  const birthYear = Number((db.prepare(`SELECT value FROM settings WHERE key = 'plan_birth_year'`).get() as { value: string } | undefined)?.value) || null;
  return {
    currency, start: { growing, flat: w.total - growing }, months: recent.length,
    birthYear, peers: peers(fx, currency, birthYear && Number(today.slice(0, 4)) - birthYear, today),
    pace: { saved: median(recent.map((r) => r.leftOver)), invested: median(recent.map((r) => r.invested)), rate: 0.05, years: 10, oneOff: null },
    scenario: parsed?.success && parsed.data.currency === currency ? parsed.data : null,
    forecast: cashForecast(db, currency, median(recent.map((r) => r.spending)), today),
    review: monthReview(db, rows, last, currency),
  };
}

export const birthYearSchema = z.object({ year: z.number().int().min(1900).max(new Date().getFullYear() - 14).nullable() });

export function saveBirthYear(db: Db, year: number | null): void {
  if (year === null) db.prepare(`DELETE FROM settings WHERE key = 'plan_birth_year'`).run();
  else db.prepare(`INSERT INTO settings (key, value) VALUES ('plan_birth_year', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`).run(String(year));
}

export function saveScenario(db: Db, s: Scenario | null): void {
  if (s === null) db.prepare(`DELETE FROM settings WHERE key = 'plan_scenario'`).run();
  else db.prepare(`INSERT INTO settings (key, value) VALUES ('plan_scenario', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`).run(JSON.stringify(scenarioSchema.parse(s)));
}

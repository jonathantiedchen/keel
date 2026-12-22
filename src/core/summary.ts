// The core loop per month: income → spending → left over → invested → kept as cash.
import type { Db } from './db.ts';
import type { CategoryKind } from './ledger.ts';
import { fxConverter } from './fxrates.ts';
import { EXCLUDED, included, paired } from './excluded.ts';

export interface CategoryTotal { categoryId: number | null; name: string; kind: CategoryKind | 'uncategorised'; amount: number }

export interface MonthSummary {
  month: string; // YYYY-MM
  currency: string; // every amount below is in this currency
  income: number; // minor units
  spending: number; // positive = money spent
  leftOver: number; // income - spending: what was added to your wealth
  invested: number; // securities bought minus sold, physical metal bought, and payments categorised as investments; negative = sold more
  kept: number; // leftOver - invested: what stayed as cash
  savingsRate: number | null; // leftOver / income
  investRate: number | null; // invested / income
  uncategorised: number; // count of transactions counted only by their sign
  approx: boolean; // some amounts were converted from another currency at ECB rates
  byCategory: CategoryTotal[];
}

interface Row {
  day: string; amount: number; currency: string; accountKind: 'bank' | 'broker'; paired: number | null;
  categoryId: number | null; categoryName: string | null; categoryKind: CategoryKind | null;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const shiftMonth = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Months can start on another day than the 1st, e.g. on payday: with `startDay` 26, "2026-11" runs from
 * 26 Oct to 25 Nov, so the salary that pays for November is in November.
 */
export function monthOf(day: string, startDay = 1): string {
  return startDay > 1 && Number(day.slice(8, 10)) >= startDay ? shiftMonth(day.slice(0, 7), 1) : day.slice(0, 7);
}

/** First and last day (inclusive, YYYY-MM-DD) covered by the months `from`..`to`. */
export function monthBounds(from: string, to: string, startDay = 1): [string, string] {
  if (startDay <= 1) return [`${from}-01`, `${to}-31`];
  return [`${shiftMonth(from, -1)}-${pad(startDay)}`, `${to}-${pad(startDay - 1)}`];
}

/** The month start day setting (1–28). */
export function monthStartDay(db: Db): number {
  const v = Number((db.prepare(`SELECT value FROM settings WHERE key = 'month_start_day'`).get() as { value: string } | undefined)?.value ?? 1);
  return Number.isInteger(v) && v >= 1 && v <= 28 ? v : 1;
}

/**
 * Suggests a start day from when the largest income lands each month over the last year: if it is usually late in the
 * month (salary), the earliest of those days. 1 when there is no such pattern.
 */
export function suggestMonthStartDay(db: Db): number {
  const rows = db.prepare(`SELECT substr(t.booked_on, 1, 7) AS m, CAST(substr(t.booked_on, 9, 2) AS INTEGER) AS d, t.amount_minor AS a
    FROM transactions t JOIN accounts ac ON ac.id = t.account_id
    WHERE ac.kind = 'bank' AND t.amount_minor > 0 AND NOT ${paired()} AND ${included()} AND t.booked_on >= date('now', '-12 months')
    ORDER BY m, a DESC`).all() as { m: string; d: number; a: number }[];
  const days = [...new Map(rows.map((r) => [r.m, r.d] as const).reverse()).values()]; // largest credit per month
  const late = days.filter((d) => d >= 20);
  if (days.length < 3 || late.length < days.length * 0.6) return 1;
  return Math.min(28, Math.min(...late));
}

/** The currency most money moves in, over bank accounts in the range; EUR when there is nothing. */
export function mainCurrency(db: Db, fromMonth: string, toMonth: string): string {
  const r = db.prepare(`SELECT t.currency, sum(abs(t.amount_minor)) AS volume FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE a.kind = 'bank' AND ${included()} AND substr(t.booked_on, 1, 7) BETWEEN ? AND ? GROUP BY t.currency ORDER BY volume DESC LIMIT 1`).get(fromMonth, toMonth) as { currency: string } | undefined;
  return r?.currency ?? 'EUR';
}

/**
 * Per month, in one currency (`currency`, or the main one). Rules:
 * - A transfer between your own accounts is neutral: the money is still yours, wherever it sits.
 * - Invested is what you actually put into assets: securities bought minus sold (trades), physical metal bought
 *   (by purchase date), and payments you categorised as investments (e.g. to a broker Keel does not see).
 * - Uncategorised bank transactions count by sign; uncategorised broker cash bookings (the cash side of trades) are left out.
 * - Amounts in other currencies are converted at the ECB rate of their day and the month is marked approx;
 *   ones with no rate at all are left out.
 */
export function cashFlow(db: Db, fromMonth: string, toMonth: string, currency?: string, startDay = monthStartDay(db)): MonthSummary[] {
  if (!MONTH.test(fromMonth) || !MONTH.test(toMonth)) throw new Error('Months must be YYYY-MM');
  const base = currency ?? mainCurrency(db, fromMonth, toMonth);
  const [first, last] = monthBounds(fromMonth, toMonth, startDay);
  const of = (day: string) => monthOf(day, startDay);
  const fx = fxConverter(db);
  const months = new Map<string, MonthSummary & { cats: Map<string, CategoryTotal> }>();
  const month = (m: string) => {
    let s = months.get(m);
    if (!s) {
      s = { month: m, currency: base, income: 0, spending: 0, leftOver: 0, invested: 0, kept: 0, savingsRate: null, investRate: null, uncategorised: 0, approx: false, byCategory: [], cats: new Map() };
      months.set(m, s);
    }
    return s;
  };
  /** The amount in the base currency, or null if it cannot be converted. Marks the month approximate when converted. */
  const inBase = (m: ReturnType<typeof month>, amount: number, cur: string, day: string) => {
    if (cur === base) return amount;
    const v = fx(amount, cur, base, day);
    if (v === null) return null;
    m.approx = true;
    return Math.round(v);
  };

  const rows = db.prepare(`SELECT t.booked_on AS day, t.amount_minor AS amount, t.currency, a.kind AS accountKind, ${paired()} AS paired,
      c.id AS categoryId, c.name AS categoryName, c.kind AS categoryKind
    FROM transactions t JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id
    WHERE t.booked_on BETWEEN ? AND ? AND ${included()}
      AND NOT EXISTS (SELECT 1 FROM reconciliation_decisions r WHERE r.transaction_id=t.id AND r.status='confirmed'
        AND ((r.kind='physical' AND EXISTS (SELECT 1 FROM physical_assets p WHERE p.id=r.target_id))
          OR (r.kind='trade' AND EXISTS (SELECT 1 FROM trades tr WHERE tr.id=r.target_id))))`).all(first, last) as Row[];
  for (const r of rows) {
    const m = month(of(r.day)); // a month with only transfers still shows, with zeros
    if (r.paired) continue;
    if (!r.categoryKind && r.accountKind === 'broker') continue;
    if (r.categoryKind === 'transfer') continue;
    const amount = inBase(m, r.amount, r.currency, r.day);
    if (amount === null) continue;
    const add = (kind: CategoryTotal['kind']) => {
      // Uncategorised money in and out stay apart, so spending by category is not netted against income.
      const name = r.categoryName ?? (amount > 0 ? 'Uncategorised income' : 'Uncategorised spending');
      const k = r.categoryId === null ? name : String(r.categoryId);
      const c = m.cats.get(k) ?? { categoryId: r.categoryId, name, kind, amount: 0 };
      c.amount += amount;
      m.cats.set(k, c);
    };
    if (!r.categoryKind) {
      m.uncategorised++;
      if (amount > 0) m.income += amount; else m.spending -= amount;
      add('uncategorised');
    } else if (r.categoryKind === 'income') { m.income += amount; add('income'); }
    else if (r.categoryKind === 'expense') { m.spending -= amount; add('expense'); }
    else if (r.categoryKind === 'investment') { m.invested -= amount; add('investment'); }
  }

  // Securities: buys add, sales subtract (amount_minor is negative for money paid).
  for (const t of db.prepare(`SELECT occurred_at AS at, amount_minor AS amount, currency FROM trades
      WHERE type IN ('buy', 'sell') AND account_id NOT IN ${EXCLUDED} AND substr(occurred_at, 1, 10) BETWEEN ? AND ?`).all(first, last) as { at: string; amount: number; currency: string }[]) {
    const m = month(of(t.at.slice(0, 10)));
    const v = inBase(m, -t.amount, t.currency, t.at.slice(0, 10));
    if (v !== null) m.invested += v;
  }
  // Physical metal, at what was paid, in the month it was bought.
  for (const p of db.prepare(`SELECT bought_on AS day, cost_minor AS cost, currency FROM physical_assets
      WHERE bought_on IS NOT NULL AND bought_on BETWEEN ? AND ?`).all(first, last) as { day: string; cost: number; currency: string }[]) {
    const m = month(of(p.day));
    const v = inBase(m, p.cost, p.currency, p.day);
    if (v !== null) m.invested += v;
  }

  return [...months.values()]
    .map(({ cats, ...m }) => {
      const leftOver = m.income - m.spending;
      return {
        ...m,
        leftOver,
        kept: leftOver - m.invested,
        savingsRate: m.income > 0 ? leftOver / m.income : null,
        investRate: m.income > 0 ? m.invested / m.income : null,
        byCategory: [...cats.values()].sort((a, b) => a.amount - b.amount),
      };
    })
    .sort((a, b) => a.month.localeCompare(b.month));
}

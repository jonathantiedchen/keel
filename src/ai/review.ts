// Monthly review: every number is computed here; a chat model only explains them in words.
import { z } from 'zod';
import type { Db } from '../core/db.ts';
import { cashFlow, monthBounds, monthOf, monthStartDay } from '../core/summary.ts';
import { topCounterparties } from '../core/ledger.ts';
import { reviewBudget } from '../core/budget.ts';
import { confirmations, followedSince, listGoals } from '../core/goals.ts';
import { toDecimal } from '../core/money.ts';
import { UserError } from '../connectors/enablebanking.ts';
import { aiFor, aiSettings, type AskJson } from './client.ts';

export interface Change { name: string; amount: number; average: number; change: number }
export interface MonthFacts {
  month: string; currency: string; complete: boolean; first: string; last: string;
  income: number; spending: number; leftOver: number; invested: number; savingsRate: number | null;
  average: { income: number; spending: number; leftOver: number; savingsRate: number | null; months: number };
  categories: Change[]; // the biggest moves against the average of the months before
  newMerchants: { name: string; amount: number; count: number }[];
  topMerchants: { name: string; amount: number; count: number }[];
  uncategorisedShare: number; // of spending
  budget: { planned: number; actual: number; over: { name: string; planned: number; actual: number }[] } | null;
  goals: { name: string; reserved: number; target: number; currency: string; before: number | null; since: string | null; startedInside: boolean }[]; // before: set aside at the start of the six months; startedInside: first confirmed during them
  trend: { month: string; income: number; spending: number; leftOver: number; invested: number; savingsRate: number | null }[]; // up to six months, ending with this one
  six: { months: number; income: number; spending: number; leftOver: number; invested: number; savingsRate: number | null };
}

const shift = (month: string, by: number) => { const d = new Date(`${month}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7); };
const COMPARE = 3; // months before, averaged
const TREND = 6; // months of progress, this one included

/** The month whose period has ended most recently (the current one is still running). */
export function lastCompleteMonth(db: Db, today = new Date().toISOString().slice(0, 10)): string {
  return shift(monthOf(today, monthStartDay(db)), -1);
}

export function monthFacts(db: Db, month: string, today = new Date().toISOString().slice(0, 10)): MonthFacts | null {
  const startDay = monthStartDay(db);
  const rows = cashFlow(db, shift(month, -(TREND - 1)), month);
  const m = rows.find((r) => r.month === month);
  if (!m || (!m.income && !m.spending)) return null;
  const before = rows.filter((r) => r.month < month && r.month >= shift(month, -COMPARE) && (r.income || r.spending));
  const trend = rows.filter((r) => r.income || r.spending).map((r) => ({ month: r.month, income: r.income, spending: r.spending, leftOver: r.leftOver, invested: r.invested, savingsRate: r.savingsRate }));
  const total = (k: 'income' | 'spending' | 'leftOver' | 'invested') => trend.reduce((n, r) => n + r[k], 0);
  const avg = (k: 'income' | 'spending' | 'leftOver') => (before.length ? Math.round(before.reduce((n, r) => n + r[k], 0) / before.length) : 0);
  const expense = (r: typeof m) => new Map(r.byCategory.filter((c) => c.kind === 'expense' || (c.kind === 'uncategorised' && c.amount < 0)).map((c) => [c.name, -c.amount]));
  const now = expense(m);
  const past = before.map(expense);
  const names = new Set([...now.keys(), ...past.flatMap((p) => [...p.keys()])]);
  const categories = [...names].map((name) => {
    const amount = now.get(name) ?? 0;
    const average = past.length ? Math.round(past.reduce((n, p) => n + (p.get(name) ?? 0), 0) / past.length) : 0;
    return { name, amount, average, change: amount - average };
  }).filter((c) => Math.abs(c.change) >= Math.max(1, m.spending * 0.02)).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 6);

  const [first, last] = monthBounds(month, month, startDay);
  const [pastFirst] = monthBounds(shift(month, -COMPARE), shift(month, -COMPARE), startDay);
  const top = topCounterparties(db, first, last, m.currency, 40);
  const seen = new Set(topCounterparties(db, pastFirst, dayBefore(first), m.currency, 500).map((t) => t.name.toLowerCase()));
  const newMerchants = top.filter((t) => !seen.has(t.name.toLowerCase()) && t.amount >= m.spending * 0.01).slice(0, 5);

  let budget: MonthFacts['budget'] = null;
  try {
    const b = reviewBudget(db, month);
    if (b.saved && b.plan.currency === m.currency) {
      budget = {
        planned: b.items.reduce((n, i) => n + i.amount, 0), actual: b.items.reduce((n, i) => n + i.actual, 0),
        over: b.items.filter((i) => i.matches && i.actual > i.amount).map((i) => ({ name: i.name, planned: i.amount, actual: i.actual })).sort((a, z2) => (z2.actual - z2.planned) - (a.actual - a.planned)).slice(0, 4),
      };
    }
  } catch { /* no budget for this month */ }

  return {
    month, currency: m.currency, complete: last < today, first, last,
    income: m.income, spending: m.spending, leftOver: m.leftOver, invested: m.invested, savingsRate: m.savingsRate,
    average: { income: avg('income'), spending: avg('spending'), leftOver: avg('leftOver'), savingsRate: avg('income') ? avg('leftOver') / avg('income') : null, months: before.length },
    categories, newMerchants, topMerchants: top.slice(0, 5),
    uncategorisedShare: m.spending > 0 ? (now.get('Uncategorised spending') ?? 0) / m.spending : 0,
    budget,
    goals: listGoals(db).filter((g) => !g.archived).map((g) => {
      // What was set aside when the six months began: the last confirmation before then, else the goal's first one.
      const [windowStart] = monthBounds(shift(month, -(TREND - 1)), shift(month, -(TREND - 1)), startDay);
      const hist = confirmations(db, g.id);
      const start = g.wholeAccount ? followedSince(db, g, windowStart) : hist.findLast((h) => h.confirmedOn <= windowStart) ?? hist[0];
      return { name: g.name, reserved: g.reserved, target: g.target, currency: g.currency, before: start ? start.reserved : null, since: start ? (start.confirmedOn <= windowStart ? windowStart : start.confirmedOn) : null, startedInside: !!start && start.confirmedOn > windowStart };
    }),
    trend,
    six: { months: trend.length, income: total('income'), spending: total('spending'), leftOver: total('leftOver'), invested: total('invested'), savingsRate: total('income') ? total('leftOver') / total('income') : null },
  };
}

function dayBefore(day: string): string { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); }

export type ReviewText = { headline: string; points: { kind: 'good' | 'watch' | 'info'; title: string; text: string }[] };

// ---------- Behaviour over several months: patterns, not one month ----------

export interface CategoryTrend { name: string; perMonth: number[]; total: number; share: number; trend: number | null } // trend: later half against earlier half
export interface MerchantHabit { name: string; total: number; payments: number; monthsActive: number; perMonth: number[]; trend: number | null }
export interface BehaviourFacts {
  from: string; to: string; months: string[]; currency: string;
  trend: MonthFacts['trend']; six: MonthFacts['six'];
  categories: CategoryTrend[]; merchants: MerchantHabit[];
  totals: Record<string, number>; // every spending category over the months, money out positive; money back (a refund, a reimbursement) negative
  recurring: { name: string; typical: number; monthsActive: number }[]; // the same merchant at a similar amount most months
  uncategorisedShare: number; goals: MonthFacts['goals'];
}

const halfTrend = (xs: number[]): number | null => {
  const h = Math.floor(xs.length / 2);
  const a = xs.slice(0, h).reduce((n, x) => n + x, 0) / Math.max(1, h), b = xs.slice(xs.length - h).reduce((n, x) => n + x, 0) / Math.max(1, h);
  return h === 0 || a === 0 ? null : (b - a) / a;
};

/** How spending behaves across the months ending with `month`: which categories and merchants grow or shrink, and what recurs. */
export function behaviourFacts(db: Db, month: string, today = new Date().toISOString().slice(0, 10)): BehaviourFacts | null {
  const m = monthFacts(db, month, today);
  if (!m || m.trend.length < 2) return null;
  const startDay = monthStartDay(db);
  const months = m.trend.map((t) => t.month);
  const rows = cashFlow(db, months[0]!, months.at(-1)!, m.currency);
  const byMonth = months.map((mo) => new Map((rows.find((r) => r.month === mo)?.byCategory ?? []).filter((c) => c.kind === 'expense' || (c.kind === 'uncategorised' && c.amount < 0)).map((c) => [c.name, -c.amount])));
  const spending = m.six.spending || 1;
  const catNames = [...new Set(byMonth.flatMap((x) => [...x.keys()]))];
  const totals = Object.fromEntries(catNames.map((name) => [name, byMonth.reduce((n, x) => n + (x.get(name) ?? 0), 0)]));
  const categories = catNames.map((name) => {
    const perMonth = byMonth.map((x) => x.get(name) ?? 0);
    const total = perMonth.reduce((n, x) => n + x, 0);
    return { name, perMonth, total, share: total / spending, trend: halfTrend(perMonth) };
  }).filter((c) => c.total > 0).sort((a, b) => b.total - a.total).slice(0, 10);

  const perMonthMerchants = months.map((mo) => { const [a, b] = monthBounds(mo, mo, startDay); return topCounterparties(db, a, b, m.currency, 300); });
  const merchantNames = new Map<string, string>();
  for (const list of perMonthMerchants) for (const t of list) merchantNames.set(t.name.toLowerCase(), t.name);
  const merchants = [...merchantNames].map(([k, name]) => {
    const cells = perMonthMerchants.map((list) => list.find((t) => t.name.toLowerCase() === k));
    const perMonth = cells.map((c) => c?.amount ?? 0);
    return { name, total: perMonth.reduce((n, x) => n + x, 0), payments: cells.reduce((n, c) => n + (c?.count ?? 0), 0), monthsActive: cells.filter(Boolean).length, perMonth, trend: halfTrend(cells.map((c) => c?.count ?? 0)) };
  }).sort((a, b) => b.total - a.total);
  const recurring = merchants.filter((x) => x.monthsActive >= Math.max(3, Math.ceil(months.length * 0.66)))
    .map((x) => { const active = x.perMonth.filter((v) => v > 0).sort((a, b) => a - b); return { name: x.name, typical: active[Math.floor(active.length / 2)]!, monthsActive: x.monthsActive, spread: (active.at(-1)! - active[0]!) / Math.max(1, active[Math.floor(active.length / 2)]!) }; })
    .filter((x) => x.spread <= 0.25).map(({ spread: _s, ...x }) => x).slice(0, 10);

  const unc = categories.find((c) => c.name === 'Uncategorised spending')?.total ?? 0;
  return { from: months[0]!, to: months.at(-1)!, months, currency: m.currency, trend: m.trend, six: m.six, categories, totals, merchants: merchants.slice(0, 12), recurring, uncategorisedShare: unc / spending, goals: m.goals };
}


export function behaviourForModel(f: BehaviourFacts, locale?: string): string {
  const nf = (() => { try { return locale ? new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : null; } catch { return null; } })();
  const a = (v: number, c = f.currency) => `${nf ? nf.format(Number(toDecimal(v, c))) : toDecimal(v, c)} ${c}`;
  const p = (r: number | null) => (r === null ? 'n/a' : `${Math.round(r * 100)} %`);
  const t = (r: number | null) => (r === null ? 'n/a' : `${r > 0 ? '+' : ''}${Math.round(r * 100)} %`);
  return JSON.stringify({
    period: `${f.from} to ${f.to}`, months: f.months,
    perMonth: f.trend.map((x) => ({ month: x.month, income: a(x.income), spending: a(x.spending), leftOver: a(x.leftOver), investedNet: a(x.invested), savingsRate: p(x.savingsRate) })),
    total: { income: a(f.six.income), spending: a(f.six.spending), leftOver: a(f.six.leftOver), investedNet: a(f.six.invested), savingsRate: p(f.six.savingsRate) },
    categories: f.categories.map((c) => ({ category: c.name, perMonth: c.perMonth.map((v) => a(v)), total: a(c.total), shareOfSpending: p(c.share), laterVsEarlierMonths: t(c.trend) })),
    merchants: f.merchants.map((x) => ({ merchant: x.name, total: a(x.total), payments: x.payments, monthsWithPayments: `${x.monthsActive} of ${f.months.length}`, paymentsLaterVsEarlierMonths: t(x.trend) })),
    recurringAtSimilarAmount: f.recurring.map((r) => ({ merchant: r.name, typicalPerMonth: a(r.typical), months: `${r.monthsActive} of ${f.months.length}` })),
    uncategorisedShareOfSpending: p(f.uncategorisedShare),
    // A goal first confirmed during the period has no earlier balance: its growth cannot be judged yet.
    goals: f.goals.map((g) => g.startedInside ? { goal: g.name, setAside: a(g.reserved, g.currency), target: a(g.target, g.currency), trackedOnlySince: g.since }
      : { goal: g.name, setAside: a(g.reserved, g.currency), target: a(g.target, g.currency), atStartOfPeriod: g.before === null ? null : a(g.before, g.currency) }),
  });
}

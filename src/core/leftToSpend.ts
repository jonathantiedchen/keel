// What can still be spent before the next salary: the money on the accounts you pay from, minus what goals set aside there,
// minus the payments still due, regular ones and those entered by hand. Only a salary Keel has seen come regularly sets the date; without one there is no figure.
import type { Db } from './db.ts';
import { fxConverter } from './fxrates.ts';
import { included, paired } from './excluded.ts';
import { cashAccounts, listGoals } from './goals.ts';
import { categoriesByOriginal } from './ledger.ts';
import { netWorth } from './networth.ts';
import { upcoming } from './expected.ts';
import { addDays, recurring } from './recurring.ts';
import { monthStartDay } from './summary.ts';

export interface LeftToSpend {
  currency: string;
  left: number | null; // null without a regular salary, or without any balance to start from
  payday: { name: string; day: string; late: boolean } | null; // late: expected before today and not booked yet
  accounts: { name: string; balance: number; at: string | null }[]; // the accounts you pay from
  goals: { name: string; amount: number }[]; // set aside on those accounts
  payments: { day: string; name: string; amount: number; byHand: boolean }[]; // still due before payday, negative
  notPaidFrom: string[]; // accounts left out because you do not pay from them, such as savings
  unknown: string[]; // accounts without a balance, and payments or accounts without an exchange rate
}

/** The months start on payday when the person chose a day, so a salary expected within a week of that day counts as that day. */
function payday(next: string, startDay: number, today: string): string {
  if (startDay > 1) for (const n of [0, -7, 7]) {
    const day = `${addDays(next, n).slice(0, 7)}-${String(startDay).padStart(2, '0')}`;
    if (day >= today && Math.abs(Date.parse(day) - Date.parse(next)) <= 7 * 86_400_000) return day;
  }
  return next < today ? today : next;
}

export function leftToSpend(db: Db, today = new Date().toISOString().slice(0, 10)): LeftToSpend {
  const { currency } = netWorth(db), fx = fxConverter(db);
  const convert = (n: number, from: string) => { const v = from === currency ? n : fx(n, from, currency, today); return v === null ? null : Math.round(v); };
  const out: LeftToSpend = { currency, left: null, payday: null, accounts: [], goals: [], payments: [], notPaidFrom: [], unknown: [] };
  const regular = recurring(db, today);
  const salaryNames = categoriesByOriginal(db).filter((c) => c.original === 'Salary').map((c) => c.name);
  const salary = regular.filter((r) => r.amount > 0 && salaryNames.includes(r.category ?? '')).sort((a, b) => a.next.localeCompare(b.next))[0];
  if (!salary) return out;
  const until = payday(salary.next, monthStartDay(db), today);
  out.payday = { name: salary.name, day: until, late: salary.next < today && until === today };

  // An account you pay from: at least three payments in the last 90 days, or your salary arrives there. Savings accounts are neither.
  const paidFrom = new Set((db.prepare(`SELECT t.account_id AS id FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
    WHERE ${included()} AND NOT ${paired()} AND t.booked_on > ? AND t.booked_on <= ?
    GROUP BY t.account_id HAVING sum(t.amount_minor < 0 AND (c.kind IS NULL OR c.kind = 'expense')) >= 3 OR sum(t.amount_minor > 0 AND c.original = 'Salary') > 0`)
    .all(addDays(today, -90), today) as { id: number }[]).map((r) => r.id));
  const goals = listGoals(db).filter((g) => !g.archived && g.reserved > 0);
  for (const a of cashAccounts(db)) {
    if (!paidFrom.has(a.id)) { out.notPaidFrom.push(a.name); continue; }
    const balance = a.balance === null ? null : convert(a.balance, a.currency);
    if (balance === null) { out.unknown.push(a.name); continue; }
    out.accounts.push({ name: a.name, balance, at: a.balanceAt ?? a.fetchedAt });
    for (const g of goals) if (g.accountId === a.id) out.goals.push({ name: g.name, amount: convert(g.reserved, g.currency)! });
  }
  // On payday itself the new salary pays. A payment already overdue is expected today, so it counts even when payday is today.
  const last = until > today ? addDays(until, -1) : today;
  for (const { day, name, amount: own, currency: from, byHand } of upcoming(db, regular.filter((r) => r.amount < 0), today, last)) {
    const amount = convert(own, from);
    if (amount !== null) out.payments.push({ day, name, amount, byHand });
    else if (!out.unknown.includes(name)) out.unknown.push(name);
  }
  const sum = (xs: number[]) => xs.reduce((n, x) => n + x, 0);
  if (out.accounts.length) out.left = sum(out.accounts.map((a) => a.balance)) - sum(out.goals.map((g) => g.amount)) + sum(out.payments.map((p) => p.amount));
  return out;
}

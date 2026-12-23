// What changed that is worth a look, for "Needs you" on Overview: a cash shortfall ahead, budget lines running over, new prices
// of regular payments, payments entered by hand that no booking was found for. Worked out from the bookings each time, without AI. Only what the person dismissed is stored.
import { z } from 'zod';
import type { Db } from './db.ts';
import { reviewBudget } from './budget.ts';
import { expectedPayments } from './expected.ts';
import { planFacts } from './plan.ts';
import { addDays, recurring, type Cadence } from './recurring.ts';
import { monthOf, monthStartDay } from './summary.ts';

/** `id` names the fact, not just the subject: a dismissed item comes back when the fact is a different one. */
export type BriefingItem = { id: string; currency: string } & (
  | { kind: 'low'; day: string; balance: number }
  | { kind: 'over'; name: string; planned: number; actual: number }
  | { kind: 'price'; name: string; cadence: Cadence; amount: number; previous: number }
  | { kind: 'unpaid'; name: string; day: string; amount: number });

const KEY = 'briefing_dismissed';
export const dismissSchema = z.object({ id: z.string().min(1).max(500) });

function dismissed(db: Db): string[] {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  return row ? JSON.parse(row.value) as string[] : [];
}

/** Items from here, and the ids dismissed so far: the page also lists things from elsewhere, dismissed the same way. */
export function briefing(db: Db, today = new Date().toISOString().slice(0, 10)): { items: BriefingItem[]; dismissed: string[] } {
  const items: BriefingItem[] = [];
  const { forecast, currency } = planFacts(db, today);
  if (forecast && forecast.low.balance < 0) {
    const { day, balance } = forecast.low;
    items.push({ id: `low|${day.slice(0, 7)}`, kind: 'low', currency, day, balance });
  }
  const month = monthOf(today, monthStartDay(db)), budget = reviewBudget(db, month);
  // Only a saved plan is the person's own. More than planned on a line that counts transfers is saving, not overspending.
  if (budget.saved) for (const i of budget.items) if (!i.transfer && i.actual > i.amount) {
    // Back after another quarter of the plan, not after every booking.
    const step = i.amount ? Math.floor((i.actual / i.amount) * 4) : 0;
    items.push({ id: `over|${month}|${i.id}|${i.amount}|${step}`, kind: 'over', currency: budget.plan.currency, name: i.name, planned: i.amount, actual: i.actual });
  }
  for (const r of recurring(db, today)) if (r.amount < 0 && r.previous !== null)
    items.push({ id: `price|${r.name}|${r.currency}|${r.previous}|${r.amount}`, kind: 'price', currency: r.currency, name: r.name, cadence: r.cadence, amount: -r.amount, previous: -r.previous });
  for (const p of expectedPayments(db, today)) if (p.next && p.next <= addDays(today, -5)) // a few days for weekends and bank holidays
    items.push({ id: `unpaid|${p.id}|${p.next}`, kind: 'unpaid', currency: p.currency, name: p.name, day: p.next, amount: p.amount });
  return { items, dismissed: dismissed(db) };
}

export function dismissItem(db: Db, id: string): void {
  const ids = [...dismissed(db).filter((x) => x !== id), id].slice(-500); // old ones are about months and prices long gone
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(ids));
}

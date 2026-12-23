// Payments the person enters because Keel has not seen them often enough to find them: a yearly insurance, a tax bill.
// Whether one is paid is not stored but looked up in the bookings each time, so a booking that arrives stops it counting.
import { z } from 'zod';
import type { Db } from './db.ts';
import { included } from './excluded.ts';
import { addDays, dueDays, type Recurring } from './recurring.ts';

const EARLY = 14, NEAR = 0.2; // days a booking may come before its due date, and how far its amount may be off
/** Days a booking may come after its due date. A monthly payment must not reach the next month's. */
const late = (every: number) => (every === 1 ? 14 : 31);

export const expectedSchema = z.object({
  name: z.string().trim().max(100).regex(/[\p{L}\p{N}]/u, 'Enter a name.'), amount: z.number().int().positive().max(1e13), currency: z.string().regex(/^[A-Z]{3}$/),
  dueOn: z.iso.date().refine((d) => d >= addDays(new Date().toISOString().slice(0, 10), -31), 'Choose the next date it is due, at most a month ago.'),
  every: z.union([z.literal(0), z.literal(1), z.literal(3), z.literal(6), z.literal(12)]), // months; 0: only once
});
export type ExpectedInput = z.infer<typeof expectedSchema>;
export interface Expected extends ExpectedInput {
  id: number;
  next: string | null; // the date it is due next, in the past while no booking is found; null once a single payment is paid
  paid: { day: string; amount: number; name: string } | null; // the latest booking found for it
}

const row = `SELECT id, name, amount_minor AS amount, currency, due_on AS dueOn, every_months AS every FROM expected_payments`;
const words = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`; // each word starts after a space, so "ing" is not found in "parking"
const apart = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86_400_000;
const similar = (a: number, b: number) => Math.abs(a - b) <= b * NEAR;

/** The k-th date: whole months later, on the last day of the month when that is shorter. */
function dateAt(p: ExpectedInput, k: number): string {
  const [y, m, d] = p.dueOn.split('-').map(Number) as [number, number, number], month = m - 1 + k * p.every;
  return new Date(Date.UTC(y, month, Math.min(d, new Date(Date.UTC(y, month + 1, 0)).getUTCDate()))).toISOString().slice(0, 10);
}

export function expectedPayments(db: Db, today = new Date().toISOString().slice(0, 10)): Expected[] {
  const list = db.prepare(`${row} ORDER BY due_on, id`).all() as (ExpectedInput & { id: number })[];
  if (!list.length) return [];
  const bookings = (db.prepare(`SELECT t.booked_on AS day, -t.amount_minor AS amount, t.currency, t.counterparty AS cp, t.description AS ds FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE a.kind = 'bank' AND ${included()} AND t.amount_minor < 0 AND t.booked_on >= ? AND t.booked_on <= ? ORDER BY t.booked_on`).all(addDays(list[0]!.dueOn, -EARLY), today) as { day: string; amount: number; currency: string; cp: string; ds: string }[])
    .map((b) => ({ ...b, text: words(`${b.cp} ${b.ds}`), used: false }));
  return list.map((p) => {
    const mine = bookings.filter((b) => b.currency === p.currency && b.text.includes(words(p.name)) && similar(b.amount, p.amount));
    let paid: Expected['paid'] = null, k = 0;
    for (let i = 0; dateAt(p, i) <= addDays(today, EARLY); i++) {
      const due = dateAt(p, i);
      const b = mine.filter((x) => !x.used && apart(x.day, due) >= -EARLY && apart(x.day, due) <= late(p.every))
        .sort((x, y) => Math.abs(x.amount - p.amount) - Math.abs(y.amount - p.amount) || Math.abs(apart(x.day, due)) - Math.abs(apart(y.day, due)))[0];
      if (b) { b.used = true; paid = { day: b.day, amount: b.amount, name: b.cp || b.ds }; k = i + 1; }
      if (!p.every) break;
    }
    if (!p.every) return { ...p, paid, next: paid ? null : p.dueOn };
    while (dateAt(p, k + 1) <= today) k++; // one still missing counts once, not once for every period since
    return { ...p, paid, next: dateAt(p, k) };
  });
}

export interface Due { day: string; name: string; amount: number; currency: string; byHand: boolean }
/** Everything expected from today to `end`: what the person entered, and `regular` payments. One that is both counts once, on the date entered. */
export function upcoming(db: Db, regular: Recurring[], today: string, end: string): Due[] {
  const hand: (Due & { every: number })[] = [];
  for (const p of expectedPayments(db, today)) if (p.next) {
    const from = { ...p, dueOn: p.next };
    for (let k = 0, day = p.next; day <= addDays(end, 31); day = dateAt(from, ++k)) {
      hand.push({ day: day < today ? today : day, name: p.name, amount: -p.amount, currency: p.currency, byHand: true, every: p.every });
      if (!p.every) break;
    }
  }
  const same = (r: Recurring, day: string) => hand.some((h) => h.currency === r.currency && words(r.name).includes(words(h.name)) && similar(-r.amount, -h.amount) && Math.abs(apart(day, h.day)) <= late(h.every));
  const found = regular.flatMap((r) => dueDays(r, today, end).filter((day) => !same(r, day)).map((day) => ({ day, name: r.name, amount: r.amount, currency: r.currency, byHand: false })));
  return [...hand.filter((h) => h.day <= end).map(({ every, ...h }) => h), ...found].sort((a, b) => a.day.localeCompare(b.day));
}

export function saveExpected(db: Db, p: ExpectedInput, id?: number): number {
  if (id === undefined) return Number(db.prepare('INSERT INTO expected_payments (name, amount_minor, currency, due_on, every_months) VALUES (?, ?, ?, ?, ?)').run(p.name, p.amount, p.currency, p.dueOn, p.every).lastInsertRowid);
  db.prepare('UPDATE expected_payments SET name = ?, amount_minor = ?, currency = ?, due_on = ?, every_months = ? WHERE id = ?').run(p.name, p.amount, p.currency, p.dueOn, p.every, id);
  return id;
}
export const deleteExpected = (db: Db, id: number) => { db.prepare('DELETE FROM expected_payments WHERE id = ?').run(id); };

/** Paid, although no booking was recognised: a single payment is done, any other moves on to its next date. */
export function markPaid(db: Db, id: number, today?: string): void {
  const p = expectedPayments(db, today).find((x) => x.id === id);
  if (!p?.next) return;
  if (p.every) db.prepare('UPDATE expected_payments SET due_on = ? WHERE id = ?').run(dateAt({ ...p, dueOn: p.next }, 1), id);
  else deleteExpected(db, id);
}

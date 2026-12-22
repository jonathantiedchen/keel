import { z } from 'zod';
import type { Db } from '../core/db.ts';
import type { Budget } from '../core/budget.ts';
import { monthBounds, monthStartDay } from '../core/summary.ts';
import { aiFor, type AskJson } from './client.ts';
import { merchantOf } from './categorise.ts';
import { included, paired } from '../core/excluded.ts';

export interface LineLink { id: string; categoryId: number | null; pattern: string; reason: string }

const SYSTEM = `You connect the lines of someone's monthly budget to their bank transactions.
Each line can match by category, by merchant text (case-insensitive "contains" on the merchant), or both; a booking must match at most one line.
- A line that covers a whole category gets just that category (e.g. "Groceries (your share)" → Groceries).
- A line for one merchant inside a broader category gets the category plus a short merchant text taken from the merchant list (e.g. "Gym" → Leisure + "fitness world").
- Several lines in the same category must each have merchant text, otherwise they would overlap.
- Lines you cannot place with confidence, catch-all lines like "Discretionary", and savings or investment lines get categoryId null and empty pattern.
Only use category ids and merchant texts from the lists given.`;

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['links'],
  properties: { links: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'categoryId', 'pattern', 'reason'],
    properties: { id: { type: 'string' }, categoryId: { type: ['integer', 'null'] }, pattern: { type: 'string' }, reason: { type: 'string' } } } } },
};
const Answer = z.object({ links: z.array(z.object({ id: z.string(), categoryId: z.number().int().nullable(), pattern: z.string().max(200), reason: z.string().max(300) })) });

const connected = (i: Budget['items'][number]) => i.categoryId !== null || !!i.pattern.trim() || i.accountId !== null;

/** Proposes how to connect the budget's unconnected lines. Name matching always; the chat model too when one is set up. Nothing is saved. */
export async function suggestBudgetLinks(db: Db, month: string, plan: Budget, ask?: AskJson): Promise<{ links: LineLink[]; usedAi: boolean; aiError: string | null }> {
  const cats = db.prepare(`SELECT id, name, kind FROM categories WHERE kind = 'expense' ORDER BY name`).all() as { id: number; name: string; kind: string }[];
  const open = plan.items.filter((i) => !connected(i) && !i.transfer);
  const links = new Map<string, LineLink>();

  // A category named in the line ("Groceries (your share)", "Insurance") is a safe match, unless two lines would share it.
  const byName = open.map((i) => ({ i, c: cats.find((c) => new RegExp(`\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(i.name)) }));
  const taken = new Set(plan.items.filter(connected).map((i) => i.categoryId));
  for (const { i, c } of byName)
    if (c && !taken.has(c.id) && byName.filter((x) => x.c?.id === c.id).length === 1) links.set(i.id, { id: i.id, categoryId: c.id, pattern: '', reason: `The name says ${c.name}` });

  let call = ask, aiError: string | null = null;
  if (!call) try { call = aiFor(db, 'Budget links'); } catch (e) { aiError = (e as Error).message; }
  const rest = open.filter((i) => !links.has(i.id));
  if (call && rest.length) {
    // Merchants of the last three months, so lines like "Gym" can be pinned to the merchant that is the gym.
    const [from] = monthBounds(shift(month, -2), month, monthStartDay(db));
    const [, to] = monthBounds(month, month, monthStartDay(db));
    const rows = db.prepare(`SELECT t.counterparty AS cp, t.description AS d, c.name AS category, -t.amount_minor AS spent
      FROM transactions t JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id
      WHERE a.kind = 'bank' AND ${included()} AND NOT ${paired()} AND t.amount_minor < 0 AND t.booked_on BETWEEN ? AND ?`).all(from, to) as { cp: string; d: string; category: string | null; spent: number }[];
    const merchants = new Map<string, { category: string | null; spent: number; n: number }>();
    for (const r of rows) {
      const m = merchantOf(r.cp || r.d).toLowerCase();
      const x = merchants.get(m) ?? { category: r.category, spent: 0, n: 0 };
      x.spent += r.spent; x.n++; merchants.set(m, x);
    }
    const top = [...merchants].sort((a, b) => b[1].spent - a[1].spent).slice(0, 80);
    const prompt = [
      `Budget currency ${plan.currency}. Lines to connect (id, name, group, monthly amount):`,
      ...rest.map((i) => `${i.id}\t${i.name}\t${i.group}\t${(i.amount / 100).toFixed(0)}`),
      '', 'Lines already connected (leave alone, avoid overlapping them):',
      ...plan.items.filter(connected).map((i) => `${i.name}\tcategory ${cats.find((c) => c.id === i.categoryId)?.name ?? 'any'}\ttext "${i.pattern}"`),
      ...[...links.values()].map((l) => `${plan.items.find((i) => i.id === l.id)!.name}\tcategory ${cats.find((c) => c.id === l.categoryId)!.name}`),
      '', 'Expense categories (id, name):', ...cats.map((c) => `${c.id}\t${c.name}`),
      '', 'Merchants over the last three months (merchant, category, bookings, total spent):',
      ...top.map(([m, x]) => `${m}\t${x.category ?? 'uncategorised'}\t${x.n}\t${(x.spent / 100).toFixed(0)}`),
    ].join('\n');
    try {
      const parsed = Answer.parse(JSON.parse(await call({ system: SYSTEM, prompt, schema: SCHEMA })));
      for (const l of parsed.links) {
        if (!rest.some((i) => i.id === l.id) || (l.categoryId !== null && !cats.some((c) => c.id === l.categoryId))) continue;
        if (l.categoryId === null && !l.pattern.trim()) continue;
        links.set(l.id, { ...l, pattern: l.pattern.trim() });
      }
    } catch (e) { aiError = (e as Error).message; }
  }
  return { links: [...links.values()], usedAi: !!call && rest.length > 0 && aiError === null, aiError };
}

function shift(month: string, by: number): string {
  const d = new Date(`${month}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}

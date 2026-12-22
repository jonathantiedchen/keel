// Fixes the chat may propose to categories, rules and transfers. The model only proposes: each change is checked here, described in
// plain words, shown to the person, and applied only when they click Apply (which checks it again).
import { z } from 'zod';
import type { Db } from '../core/db.ts';
import { createRule, deleteRule, listCategories, setCategory, type RuleField } from '../core/ledger.ts';
import { UserError } from '../connectors/enablebanking.ts';
import { decideReconciliation, transferLink } from '../core/reconciliation.ts';
import { toDecimal } from '../core/money.ts';

export const changeSchema = z.object({
  kind: z.enum(['set_category', 'create_rule', 'delete_rule', 'link_transfer']),
  transactionIds: z.array(z.number().int().positive()).max(200).default([]), // set_category; link_transfer: the money out, then the money in
  category: z.string().max(80).default(''), // set_category and create_rule; "uncategorised" hands bookings back to the rules
  field: z.enum(['counterparty', 'description', 'any', '']).default(''), // create_rule
  pattern: z.string().max(200).default(''), // create_rule
  ruleId: z.number().int().nonnegative().default(0), // delete_rule, with the rule's pattern in pattern once proposed
});
export type Change = z.infer<typeof changeSchema>;
export interface Proposal extends Change { summary: string }

/** For the model's answer schema (strict JSON schema: every field required). */
export const CHANGE_JSON = {
  type: 'object', additionalProperties: false, required: ['kind', 'transactionIds', 'category', 'field', 'pattern', 'ruleId'],
  properties: {
    kind: { type: 'string', enum: ['set_category', 'create_rule', 'delete_rule', 'link_transfer'] },
    transactionIds: { type: 'array', items: { type: 'integer' } }, category: { type: 'string' },
    field: { type: 'string', enum: ['counterparty', 'description', 'any', ''] }, pattern: { type: 'string' }, ruleId: { type: 'integer' },
  },
} as const;

const categoryId = (db: Db, name: string): number | null | undefined => {
  if (name.trim().toLowerCase() === 'uncategorised') return null;
  return listCategories(db).find((c) => c.name.toLowerCase() === name.trim().toLowerCase())?.id; // undefined: no such category
};

/** The change in plain words, or null when it does not hold (an id or category that does not exist, a too short pattern). */
export function describe(db: Db, c: Change): string | null {
  if (c.kind === 'delete_rule') {
    const r = db.prepare(`SELECT r.pattern, c.name, (SELECT count(*) FROM transactions WHERE rule_id = r.id) AS n FROM rules r JOIN categories c ON c.id = r.category_id WHERE r.id = ?`)
      .get(c.ruleId) as { pattern: string; name: string; n: number } | undefined;
    // Rule ids are reused after a delete: the pattern pins the rule that was proposed.
    if (!r || (c.pattern && r.pattern.toLowerCase() !== c.pattern.trim().toLowerCase())) return null;
    return `Delete the rule "${r.pattern}" → ${r.name} (now categorises ${r.n} ${r.n === 1 ? 'booking' : 'bookings'})`;
  }
  if (c.kind === 'link_transfer') {
    const [out, into] = c.transactionIds;
    const l = c.transactionIds.length === 2 ? transferLink(db, out!, into!) : null;
    if (!l) return null;
    // Without account names: the summary goes back to the model with the next message.
    const text = (id: number) => { const r = db.prepare('SELECT counterparty, description FROM transactions WHERE id = ?').get(id) as { counterparty: string; description: string }; return r.counterparty || r.description.slice(0, 40); };
    return `Link as a move between your own accounts: ${toDecimal(l.amount, l.currency)} ${l.currency} out on ${l.date} (${text(out!)}) and ${toDecimal(l.targetAmount, l.targetCurrency)} ${l.targetCurrency} in on ${l.targetDate} (${text(into!)}); neither counts as spending or income`;
  }
  const id = categoryId(db, c.category);
  if (id === undefined) return null;
  const name = id === null ? 'Uncategorised' : listCategories(db).find((x) => x.id === id)!.name;
  if (c.kind === 'create_rule') {
    if (!c.field || c.pattern.trim().length < 2 || id === null) return null;
    return `New rule: ${c.field === 'any' ? 'counterparty or description' : c.field} contains "${c.pattern.trim()}" → ${name}`;
  }
  const ids = [...new Set(c.transactionIds)];
  if (!ids.length) return null;
  const rows = db.prepare(`SELECT counterparty, description FROM transactions WHERE id IN (${ids.map(() => '?').join()})`).all(...ids) as { counterparty: string; description: string }[];
  if (rows.length !== ids.length) return null;
  const names = [...new Set(rows.map((r) => r.counterparty || r.description.slice(0, 40)))];
  return `${id === null ? 'Hand back to the rules' : `Set to ${name}`}: ${ids.length} ${ids.length === 1 ? 'booking' : 'bookings'} (${names.slice(0, 3).join(', ')}${names.length > 3 ? ', …' : ''})${id === null ? '' : ', by hand'}`;
}

/** The model's proposals that hold, each with its description; the rest are dropped. */
export function proposals(db: Db, raw: unknown[]): Proposal[] {
  const out: Proposal[] = [];
  for (const r of raw.slice(0, 10)) {
    const c = changeSchema.safeParse(r);
    if (!c.success) continue;
    let change = c.data.kind === 'delete_rule' // pin the rule by its pattern, for when it is applied later
      ? { ...c.data, pattern: (db.prepare('SELECT pattern FROM rules WHERE id = ?').get(c.data.ruleId) as { pattern: string } | undefined)?.pattern ?? '' } : c.data;
    const [a, b] = change.transactionIds; // a transfer named in the other order: money in first
    if (change.kind === 'link_transfer' && change.transactionIds.length === 2 && !transferLink(db, a!, b!) && transferLink(db, b!, a!)) change = { ...change, transactionIds: [b!, a!] };
    const summary = describe(db, change);
    if (summary) out.push({ ...change, summary });
  }
  return out;
}

/** Applies changes the person confirmed, all or none. Checked again: the data may have changed since they were proposed. */
export function applyChanges(db: Db, changes: Change[]): { applied: number } {
  return db.transaction(() => {
    for (const c of changes) {
      if (!describe(db, c)) throw new UserError('A change no longer fits your data (a booking, rule or category is gone). Ask again.');
      if (c.kind === 'delete_rule') deleteRule(db, c.ruleId);
      else if (c.kind === 'link_transfer') decideReconciliation(db, 'transfer', c.transactionIds[0]!, c.transactionIds[1]!, true);
      else if (c.kind === 'create_rule') createRule(db, { field: c.field as RuleField, pattern: c.pattern, categoryId: categoryId(db, c.category)! });
      else for (const t of new Set(c.transactionIds)) setCategory(db, t, categoryId(db, c.category)!);
    }
    return { applied: changes.length };
  })();
}

// Changes the chat may propose to categories, rules, transfers, the budget and goals. The model only proposes: each change is checked here, described in
// plain words, shown to the person, and applied only when they click Apply (which checks it again).
import { z } from 'zod';
import type { Db } from '../core/db.ts';
import { createRule, deleteRule, listCategories, setCategory, type RuleField } from '../core/ledger.ts';
import { UserError } from '../connectors/enablebanking.ts';
import { decideReconciliation, transferLink } from '../core/reconciliation.ts';
import { parseAmount, toDecimal } from '../core/money.ts';
import { budgetToChange, saveBudget } from '../core/budget.ts';
import { fundStatus, isinSchema } from '../connectors/fundfacts.ts';
import { fundCosts, saveCosts } from './funds.ts';
import { cashAccounts, listGoals, saveGoal } from '../core/goals.ts';

const KINDS = ['set_category', 'create_rule', 'delete_rule', 'link_transfer', 'set_budget_line', 'add_budget_line', 'set_goal_target', 'add_goal', 'look_up_fund', 'set_fund_cost'] as const;

export const changeSchema = z.object({
  kind: z.enum(KINDS),
  transactionIds: z.array(z.number().int().positive()).max(200).default([]), // set_category; link_transfer: the money out, then the money in
  category: z.string().max(80).default(''), // set_category, create_rule and add_budget_line; "uncategorised" hands bookings back to the rules
  field: z.enum(['counterparty', 'description', 'any', '']).default(''), // create_rule
  pattern: z.string().max(200).default(''), // create_rule; look_up_fund and set_fund_cost: the ISIN
  ruleId: z.number().int().nonnegative().default(0), // delete_rule, with the rule's pattern in pattern once proposed
  name: z.string().trim().max(100).default(''), // the budget line, goal or fund
  month: z.string().max(7).default(''), // budget lines: YYYY-MM
  group: z.string().trim().max(100).default(''), // add_budget_line
  amount: z.string().max(20).default(''), // budget lines: planned per month; goals: the target; set_fund_cost: percent per year. Decimal, e.g. "250.00"
  currency: z.string().max(3).default(''), // add_goal
  before: z.string().max(40).default(''), // set by Keel: the amount when it was proposed, so an outdated proposal is refused
  accountId: z.number().int().nonnegative().default(0), // add_goal: picked by the person, never by the model
});
export type Change = z.infer<typeof changeSchema>;
export interface Proposal extends Change { summary: string }

/** For the model's answer schema (strict JSON schema: every field required). */
export const CHANGE_JSON = {
  type: 'object', additionalProperties: false, required: ['kind', 'transactionIds', 'category', 'field', 'pattern', 'ruleId', 'name', 'month', 'group', 'amount', 'currency'],
  properties: {
    kind: { type: 'string', enum: KINDS },
    transactionIds: { type: 'array', items: { type: 'integer' } }, category: { type: 'string' },
    field: { type: 'string', enum: ['counterparty', 'description', 'any', ''] }, pattern: { type: 'string' }, ruleId: { type: 'integer' },
    name: { type: 'string' }, month: { type: 'string' }, group: { type: 'string' }, amount: { type: 'string' }, currency: { type: 'string' },
  },
} as const;

const categoryId = (db: Db, name: string): number | null | undefined => {
  if (name.trim().toLowerCase() === 'uncategorised') return null;
  return listCategories(db).find((c) => c.name.toLowerCase() === name.trim().toLowerCase())?.id; // undefined: no such category
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** The one item with this name; two of the same name are ambiguous. */
const byName = <T extends { name: string }>(list: T[], name: string): T | undefined => { const hits = list.filter((x) => same(x.name, name)); return hits.length === 1 ? hits[0] : undefined; };
/** A plain decimal such as "250.00" in minor units, or null. */
const minor = (text: string, currency: string, max: number): number | null => {
  if (!/^\d+(\.\d+)?$/.test(text.trim())) return null;
  try { const n = parseAmount(text, '.', currency); return n <= max ? n : null; } catch { return null; }
};

/** A budget change worked out: the whole plan to save for the month, with the line's amount before. */
function budgetChange(db: Db, c: Change) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(c.month) || !c.name) return null;
  const base = budgetToChange(db, c.month);
  const amount = base && minor(c.amount, base.plan.currency, 1e12);
  if (!base || amount === null) return null;
  const { plan } = base, money = (v: number) => `${toDecimal(v, plan.currency)} ${plan.currency}`;
  const note = base.from === c.month ? '' : `. ${c.month} has no saved budget yet: it starts as a copy of ${base.from}`;
  if (c.kind === 'set_budget_line') {
    const line = byName(plan.items, c.name);
    if (!line || line.amount === amount) return null;
    return { before: money(line.amount), summary: `Budget ${c.month}, ${line.name}: ${money(line.amount)} → ${money(amount!)}${note}`,
      plan: { ...plan, items: plan.items.map((i) => (i === line ? { ...i, amount: amount! } : i)) } };
  }
  const category = listCategories(db).find((x) => x.kind === 'expense' && same(x.name, c.category));
  // A second line for the same category would match the same bookings, and then neither line counts them.
  if (!category || plan.items.length >= 100 || plan.items.some((i) => same(i.name, c.name) || i.categoryId === category.id)) return null;
  const group = plan.items.find((i) => same(i.group, c.group))?.group ?? (c.group || 'Discretionary');
  return { before: '', summary: `Budget ${c.month}, new line ${c.name}: ${money(amount!)}, under ${group}, counts ${category.name}${note}`,
    plan: { ...plan, items: [...plan.items, { id: crypto.randomUUID(), name: c.name, group, amount: amount!, categoryId: category.id, accountId: null, pattern: '', transfer: false, note: '' }] } };
}

/** A goal change worked out: what to save, with the target before. A new goal has no account until the person picks one. */
function goalChange(db: Db, c: Change) {
  const goals = listGoals(db).filter((g) => !g.archived), today = new Date().toISOString().slice(0, 10);
  if (c.kind === 'set_goal_target') {
    const g = byName(goals, c.name), target = g && minor(c.amount, g.currency, 1e13);
    if (!g || !target || target === g.target) return null;
    const money = (v: number) => `${toDecimal(v, g.currency)} ${g.currency}`;
    return { before: money(g.target), summary: `Goal ${g.name}: target ${money(g.target)} → ${money(target)}`, id: g.id,
      input: { accountId: g.accountId, name: g.name, target, reserved: g.reserved, confirmedOn: g.wholeAccount ? today : g.confirmedOn, wholeAccount: !!g.wholeAccount, note: g.note } };
  }
  const accounts = cashAccounts(db).filter((a) => a.currency === c.currency && !goals.some((g) => g.wholeAccount && g.accountId === a.id));
  const target = accounts.length ? minor(c.amount, c.currency, 1e13) : null;
  if (!c.name || !target || goals.some((g) => same(g.name, c.name)) || (c.accountId && !accounts.some((a) => a.id === c.accountId))) return null;
  return { before: '', summary: `New goal ${c.name}: target ${toDecimal(target, c.currency)} ${c.currency}, nothing put aside yet`, id: undefined,
    input: { accountId: c.accountId, name: c.name, target, reserved: 0, confirmedOn: today } };
}
const isBudget = (c: Change) => c.kind === 'set_budget_line' || c.kind === 'add_budget_line';
const isGoal = (c: Change) => c.kind === 'set_goal_target' || c.kind === 'add_goal';

/** The change in plain words, or null when it does not hold (an id or category that does not exist, a too short pattern). */
export function describe(db: Db, c: Change): string | null {
  if (isBudget(c) || isGoal(c)) {
    const x = isBudget(c) ? budgetChange(db, c) : goalChange(db, c);
    return x && (!c.before || c.before === x.before) ? x.summary : null;
  }
  if (c.kind === 'look_up_fund') {
    const isin = isinSchema.safeParse(c.pattern), f = fundStatus(db);
    if (!isin.success || !f.keyHint || f.left?.remaining === 0 || f.reports.some((r) => r.isin === isin.data && Date.parse(r.fetchedAt) > Date.now() - 30 * 86_400_000)) return null;
    return `Look up ${c.name ? `${c.name} (${isin.data})` : isin.data} at FundFacts: uses 1 of your ${f.left ? `${f.left.remaining} lookups left` : 'lookups'} this month`;
  }
  if (c.kind === 'set_fund_cost') {
    const fund = fundCosts(db).funds.find((f) => f.isin === c.pattern.trim().toUpperCase()), cost = /^\d{1,2}(\.\d{1,4})?$/.test(c.amount.trim()) ? Number(c.amount) : NaN;
    if (!fund || !(cost <= 20) || cost === fund.cost) return null;
    return `Yearly cost of ${fund.name}: ${fund.cost === null ? '' : `${fund.cost} % → `}${cost} %`;
  }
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
  const out: Proposal[] = [], taken = new Set<string>();
  for (const r of raw.slice(0, 10)) {
    const c = changeSchema.safeParse(r);
    if (!c.success) continue;
    let change = c.data.kind === 'delete_rule' // pin the rule by its pattern, for when it is applied later
      ? { ...c.data, pattern: (db.prepare('SELECT pattern FROM rules WHERE id = ?').get(c.data.ruleId) as { pattern: string } | undefined)?.pattern ?? '' } : c.data;
    const [a, b] = change.transactionIds; // a transfer named in the other order: money in first
    if (change.kind === 'link_transfer' && change.transactionIds.length === 2 && !transferLink(db, a!, b!) && transferLink(db, b!, a!)) change = { ...change, transactionIds: [b!, a!] };
    // Two changes to one line or goal, or two new lines for one category, could not both be applied.
    if (isBudget(change) || isGoal(change)) {
      change = { ...change, accountId: 0, before: (isBudget(change) ? budgetChange(db, change) : goalChange(db, change))?.before ?? '' };
      const keys = [`${isBudget(change) ? change.month : 'goal'}|${change.name.toLowerCase()}`, ...(change.kind === 'add_budget_line' ? [`${change.month}|category|${change.category.trim().toLowerCase()}`] : [])];
      if (keys.some((k) => taken.has(k))) continue;
      if (describe(db, change)) keys.forEach((k) => taken.add(k));
    }
    if (change.kind === 'look_up_fund' || change.kind === 'set_fund_cost') {
      change = { ...change, pattern: change.pattern.trim().toUpperCase() };
      if (taken.has(change.kind + change.pattern)) continue;
      taken.add(change.kind + change.pattern);
    }
    const summary = describe(db, change);
    if (summary) out.push({ ...change, summary });
  }
  return out;
}

/** Applies changes the person confirmed, all or none. Checked again: the data may have changed since they were proposed. */
export function applyChanges(db: Db, changes: Change[]): { applied: number } {
  return db.transaction(() => {
    for (const c of changes) {
      if (c.kind === 'look_up_fund') throw new UserError('A fund is looked up on its own, not with other changes.'); // takes minutes: POST /api/funds/<ISIN>
      if (!describe(db, c)) throw new UserError('A change no longer fits your data (a booking, rule or category is gone, or a budget line or goal has changed). Ask again.');
      if (isBudget(c)) saveBudget(db, c.month, budgetChange(db, c)!.plan);
      else if (isGoal(c)) {
        const g = goalChange(db, c)!;
        if (!g.input.accountId) throw new UserError('Choose the account this goal is kept on.');
        saveGoal(db, g.input, g.id);
      } else if (c.kind === 'set_fund_cost') saveCosts(db, { [c.pattern.trim().toUpperCase()]: Number(c.amount) });
      else if (c.kind === 'delete_rule') deleteRule(db, c.ruleId);
      else if (c.kind === 'link_transfer') decideReconciliation(db, 'transfer', c.transactionIds[0]!, c.transactionIds[1]!, true);
      else if (c.kind === 'create_rule') createRule(db, { field: c.field as RuleField, pattern: c.pattern, categoryId: categoryId(db, c.category)! });
      else for (const t of new Set(c.transactionIds)) setCategory(db, t, categoryId(db, c.category)!);
    }
    return { applied: changes.length };
  })();
}

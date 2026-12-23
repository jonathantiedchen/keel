import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, type Db } from '../core/db.ts';
import { createAccount, listCategories } from '../core/ledger.ts';
import { getBudget, saveBudget, type Budget } from '../core/budget.ts';
import { archiveGoal, goalHistory, listGoals, saveGoal } from '../core/goals.ts';
import { applyChanges, proposals } from './fixes.ts';
import { lookup } from './insights.ts';

function setup() {
  const db = openDb({ path: ':memory:' });
  const bank = createAccount(db, { name: 'Giro Jane Doe', currency: 'EUR', kind: 'bank' });
  db.prepare(`UPDATE accounts SET balance_minor = 500000, balance_currency = 'EUR' WHERE id = ?`).run(bank);
  const cat = (n: string) => listCategories(db).find((c) => c.name === n)!.id;
  const line = (name: string, amount: number, category: string) => ({ id: name, name, group: 'Everyday', amount, categoryId: cat(category), pattern: '', accountId: null, transfer: false, note: 'mine' });
  const plan: Budget = { currency: 'EUR', income: 300000, items: [line('Dining out', 30000, 'Dining out'), line('Food', 40000, 'Groceries')] };
  return { db, bank, plan };
}
const amounts = (db: Db, month: string) => Object.fromEntries(getBudget(db, month).plan.items.map((i) => [i.name, i.amount]));

test('budget: old and new amounts are shown, nothing changes before it is applied, other months stay', () => {
  const { db, plan } = setup();
  saveBudget(db, '2026-11', plan); saveBudget(db, '2026-12', plan);
  const p = proposals(db, [
    { kind: 'set_budget_line', month: '2026-12', name: 'dining out', amount: '250' },
    { kind: 'add_budget_line', month: '2026-12', name: 'Trips', group: 'everyday', amount: '50.00', category: 'Travel' },
  ]);
  assert.deepEqual(p.map((c) => c.summary), [
    'Budget 2026-12, Dining out: 300.00 EUR → 250.00 EUR',
    'Budget 2026-12, new line Trips: 50.00 EUR, under Everyday, counts Travel',
  ]);
  assert.deepEqual(getBudget(db, '2026-12').plan, plan);
  applyChanges(db, p);
  assert.deepEqual(amounts(db, '2026-12'), { 'Dining out': 25000, Food: 40000, Trips: 5000 });
  assert.deepEqual(getBudget(db, '2026-12').plan.items[1], plan.items[1], 'the other line is untouched');
  assert.deepEqual(getBudget(db, '2026-11').plan, plan);
});

test('budget: a month without a plan starts from the latest earlier one, for several changes at once; never from the example', () => {
  const { db, plan } = setup();
  const change = { kind: 'set_budget_line', month: '2027-01', name: 'Food', amount: '410' };
  assert.deepEqual(proposals(db, [{ ...change, name: 'Rent', amount: '900' }]), [], 'the example budget is not yours');
  saveBudget(db, '2027-02', plan);
  assert.deepEqual(proposals(db, [change]), [], 'a later plan is not a start');
  saveBudget(db, '2026-10', { ...plan, items: [] }); saveBudget(db, '2026-11', plan);
  const p = proposals(db, [change, { ...change, name: 'Dining out', amount: '290' }]);
  assert.match(p[0]!.summary, /2027-01 has no saved budget yet: it starts as a copy of 2026-11/);
  const seen = lookup(db, 'budget_and_goals', { query: '', from: '2027-01', to: '' }) as any;
  assert.equal(seen.budget.changesStartFromPlanOf, '2026-11');
  assert.deepEqual(seen.budget.lines[1], { line: 'Food', group: 'Everyday', category: 'Groceries', planned: '400.00' });
  applyChanges(db, p);
  assert.deepEqual(amounts(db, '2027-01'), { 'Dining out': 29000, Food: 41000 });
  assert.deepEqual(getBudget(db, '2026-11').plan, plan);
});

test('budget: refuses what cannot work, and proposals that are out of date, all or none', () => {
  const { db, plan } = setup();
  saveBudget(db, '2026-12', plan);
  const set = { kind: 'set_budget_line', month: '2026-12', name: 'Food', amount: '410' }, add = { kind: 'add_budget_line', month: '2026-12', name: 'Fun', amount: '10', category: 'Leisure' };
  for (const bad of [{ ...set, name: 'Nope' }, { ...set, amount: '400.00' }, { ...set, amount: '-5' }, { ...set, amount: '1,000' }, { ...set, amount: '1.234' }, { ...set, month: '2026-13' }, { ...set, month: '' },
    { ...add, category: 'Groceries' }, { ...add, name: 'food' }, { ...add, category: 'Salary' }, { ...add, category: 'Nope' }, { ...add, category: '' }]) assert.deepEqual(proposals(db, [bad]), [], JSON.stringify(bad));
  assert.equal(proposals(db, [set, { ...set, amount: '420' }]).length, 1, 'one change per line');
  assert.equal(proposals(db, [add, { ...add, name: 'More fun' }]).length, 1, 'one new line per category');
  const p = proposals(db, [{ ...set, name: 'Dining out', before: 'made up' }, set]);
  assert.equal(p.length, 2, 'what the model says about the old amount is ignored');
  saveBudget(db, '2026-12', { ...plan, items: plan.items.map((i) => (i.name === 'Food' ? { ...i, amount: 45000 } : i)) });
  assert.throws(() => applyChanges(db, p), /no longer fits/);
  assert.deepEqual(amounts(db, '2026-12'), { 'Dining out': 30000, Food: 45000 }, 'the first change is not kept either');
});

test('goals: a new target keeps what is put aside; a new goal waits for the account the person picks', () => {
  const { db, bank } = setup();
  const id = saveGoal(db, { accountId: bank, name: 'Emergency fund', target: 500000, reserved: 200000, confirmedOn: '2026-10-01', note: 'keep' });
  const p = proposals(db, [{ kind: 'set_goal_target', name: 'emergency fund', amount: '6000' }, { kind: 'add_goal', name: 'Norway', amount: '1500', currency: 'EUR', accountId: bank }]);
  assert.deepEqual(p.map((c) => c.summary), ['Goal Emergency fund: target 5000.00 EUR → 6000.00 EUR', 'New goal Norway: target 1500.00 EUR, nothing put aside yet']);
  assert.equal(p[1]!.accountId, 0, 'the model cannot pick the account');
  assert.ok(!JSON.stringify(p).includes('Jane Doe'));
  assert.throws(() => applyChanges(db, p), /Choose the account/);
  assert.equal(listGoals(db)[0]!.target, 500000, 'all or none');
  applyChanges(db, [p[0]!, { ...p[1]!, accountId: bank }]);
  const [fund, trip] = listGoals(db);
  assert.deepEqual([fund!.target, fund!.reserved, fund!.confirmedOn, fund!.note], [600000, 200000, '2026-10-01', 'keep']);
  assert.deepEqual([trip!.name, trip!.target, trip!.reserved, trip!.accountId], ['Norway', 150000, 0, bank]);
  assert.equal(goalHistory(db, id).length, 2);
  assert.throws(() => applyChanges(db, [p[0]!]), /no longer fits/);
  for (const bad of [{ kind: 'add_goal', name: 'norway', amount: '1', currency: 'EUR' }, { kind: 'add_goal', name: 'Car', amount: '1', currency: 'USD' }, { kind: 'add_goal', name: 'Car', amount: '0', currency: 'EUR' }, { kind: 'add_goal', name: 'Car', amount: '1', currency: 'x' }]) assert.deepEqual(proposals(db, [bad]), []);
});

test('goals: a whole-account goal keeps following its account, and leaves no room for another goal there', () => {
  const { db, bank } = setup();
  const old = saveGoal(db, { accountId: bank, name: 'Old', target: 100, reserved: 0, confirmedOn: '2026-10-01' }); archiveGoal(db, old);
  saveGoal(db, { accountId: bank, name: 'Savings', target: 900000, reserved: 0, confirmedOn: '2026-10-01', wholeAccount: true });
  assert.deepEqual(proposals(db, [{ kind: 'add_goal', name: 'Car', amount: '100', currency: 'EUR' }, { kind: 'set_goal_target', name: 'Old', amount: '5' }]), []);
  applyChanges(db, proposals(db, [{ kind: 'set_goal_target', name: 'Savings', amount: '8000' }]));
  const g = listGoals(db).find((x) => x.name === 'Savings')!;
  assert.deepEqual([g.target, g.reserved, g.wholeAccount], [800000, 500000, 1]);
});

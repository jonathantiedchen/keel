import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../core/db.ts';
import { createAccount, createRule, importRows, listCategories } from '../core/ledger.ts';
import { lastCompleteMonth, monthFacts } from './review.ts';

const row = (date: string, amount: number, counterparty: string) => ({ date, amount, currency: 'EUR', counterparty, description: '' });

function ledger() {
  const db = openDb({ path: ':memory:' });
  const a = createAccount(db, { name: 'Giro Jane Doe', currency: 'EUR', kind: 'bank' });
  const rows = [];
  for (const m of ['07', '08', '09']) rows.push(row(`2026-${m}-01`, 300000, 'Employer'), row(`2026-${m}-05`, -40000, 'REWE'), row(`2026-${m}-10`, -20000, 'Bistro'));
  rows.push(row('2026-10-01', 300000, 'Employer'), row('2026-10-05', -41000, 'REWE'), row('2026-10-10', -65000, 'Bistro'), row('2026-10-12', -15000, 'NEW GYM'));
  importRows(db, a, rows);
  const cat = (n: string) => listCategories(db).find((c) => c.name === n)!.id;
  createRule(db, { field: 'counterparty', pattern: 'rewe', categoryId: cat('Groceries') });
  createRule(db, { field: 'counterparty', pattern: 'bistro', categoryId: cat('Dining out') });
  createRule(db, { field: 'counterparty', pattern: 'employer', categoryId: cat('Salary') });
  return db;
}

test('facts: the month against the average of the three before, biggest moves and new merchants', () => {
  const db = ledger();
  const f = monthFacts(db, '2026-10', '2026-11-20')!;
  assert.deepEqual([f.income, f.spending, f.average.spending, f.average.months, f.complete], [300000, 121000, 60000, 3, true]);
  assert.deepEqual(f.categories[0], { name: 'Dining out', amount: 65000, average: 20000, change: 45000 });
  assert.deepEqual(f.newMerchants.map((m) => m.name), ['NEW GYM']);
  // Six months of progress: only months with data count (July to October here).
  assert.deepEqual(f.trend.map((t) => [t.month, t.leftOver]), [['2026-07', 240000], ['2026-08', 240000], ['2026-09', 240000], ['2026-10', 179000]]);
  assert.deepEqual([f.six.months, f.six.leftOver], [4, 899000]);
  assert.equal(monthFacts(db, '2026-12'), null);
  assert.equal(lastCompleteMonth(db, '2026-11-20'), '2026-10');
});

test('goal growth over the six months: from the last confirmation before they began', async () => {
  const { saveGoal } = await import('../core/goals.ts');
  const db = ledger();
  const acct = (db.prepare(`SELECT id FROM accounts LIMIT 1`).get() as { id: number }).id;
  db.prepare(`UPDATE accounts SET balance_minor = 10000000, balance_currency = 'EUR' WHERE id = ?`).run(acct);
  const id = saveGoal(db, { accountId: acct, name: 'Emergency fund', target: 500000, reserved: 100000, confirmedOn: '2026-03-01', note: '' });
  saveGoal(db, { accountId: acct, name: 'Emergency fund', target: 500000, reserved: 300000, confirmedOn: '2026-10-20', note: '' }, id);
  const g = monthFacts(db, '2026-10', '2026-11-20')!.goals[0]!;
  assert.deepEqual([g.reserved, g.before, g.since, g.startedInside], [300000, 100000, '2026-05-01', false]);
});

test('behaviour: category trends from the earlier to the later months, and what recurs at a similar amount', async () => {
  const { behaviourFacts, behaviourForModel } = await import('./review.ts');
  const db = ledger();
  const b = behaviourFacts(db, '2026-10', '2026-11-20')!;
  assert.deepEqual(b.months, ['2026-07', '2026-08', '2026-09', '2026-10']);
  const dining = b.categories.find((c) => c.name === 'Dining out')!;
  assert.deepEqual([dining.perMonth, dining.trend], [[20000, 20000, 20000, 65000], 1.125]);
  assert.deepEqual(b.recurring.map((r) => [r.name, r.typical, r.monthsActive]), [['REWE', 40000, 4]]); // Bistro varies too much
  const text = behaviourForModel(b, 'de-DE');
  assert.ok(text.includes('"laterVsEarlierMonths":"+113 %"') && !text.includes('Jane Doe'));
});

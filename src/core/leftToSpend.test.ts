import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { saveGoal } from './goals.ts';
import { createAccount, importRows, listCategories, renameCategory } from './ledger.ts';
import { leftToSpend } from './leftToSpend.ts';

/** Salary around the 27th, rent on the 1st, a subscription on the 15th and insurance on the 24th; a savings account that only receives. */
function household({ salary = true, startDay = 1 } = {}) {
  const db = openDb({ path: ':memory:' });
  const main = createAccount(db, { name: 'Everyday', currency: 'EUR', kind: 'bank' }), savings = createAccount(db, { name: 'Savings', currency: 'EUR', kind: 'bank' });
  const rows: { date: string; amount: number; currency: string; counterparty: string; description: string }[] = [], saved: typeof rows = [];
  for (let m = 6; m <= 12; m++) {
    const add = (day: string, amount: number, counterparty: string) => { const date = `2026-${String(m).padStart(2, '0')}-${day}`; if (date <= '2026-12-20') rows.push({ date, amount, currency: 'EUR', counterparty, description: '' }); };
    add('01', -900_00, 'Landlord'); add('15', -12_00, 'Music'); add('24', -50_00, 'Insurer'); add('27', 3_000_00, 'Employer');
    if (m < 12) saved.push({ date: `2026-${String(m).padStart(2, '0')}-28`, amount: 100_00, currency: 'EUR', counterparty: 'Me', description: '' });
  }
  importRows(db, main, rows); importRows(db, savings, saved);
  if (salary) db.prepare(`UPDATE transactions SET category_id = ? WHERE counterparty = 'Employer'`).run(listCategories(db).find((c) => c.name === 'Salary')!.id);
  db.prepare(`UPDATE accounts SET balance_minor = CASE id WHEN ? THEN 100000 ELSE 500000 END, balance_currency = 'EUR', balance_at = '2026-12-20'`).run(main);
  db.prepare(`INSERT INTO settings (key, value) VALUES ('month_start_day', ?)`).run(String(startDay));
  return { db, main, savings };
}

test('left to spend: balance of the accounts you pay from, minus goals there, minus what is due before payday', () => {
  const { db, main, savings } = household();
  saveGoal(db, { accountId: main, name: 'Bike', target: 500_00, reserved: 200_00, confirmedOn: '2026-12-01' });
  saveGoal(db, { accountId: savings, name: 'Reserve', target: 9_000_00, reserved: 1_000_00, confirmedOn: '2026-12-01' });
  const l = leftToSpend(db, '2026-12-20');
  assert.deepEqual([l.payday!.name, l.payday!.day, l.payday!.late], ['Employer', '2026-12-28', false]); // 27 Nov plus the usual 31 days
  assert.deepEqual(l.payments.map((p) => [p.name, p.amount]), [['Insurer', -50_00]]); // rent and music come after payday
  assert.deepEqual([l.accounts.map((a) => a.name), l.goals.map((g) => g.name), l.notPaidFrom], [['Everyday'], ['Bike'], ['Savings']]);
  assert.equal(l.left, 1_000_00 - 200_00 - 50_00);
});

test('left to spend: ends on the day the person starts months on, and a late salary is said to be late', () => {
  assert.equal(leftToSpend(household({ startDay: 26 }).db, '2026-12-20').payday!.day, '2026-12-26');
  assert.equal(leftToSpend(household({ startDay: 10 }).db, '2026-12-20').payday!.day, '2026-12-28'); // that day is not about this salary
  const late = leftToSpend(household({ startDay: 26 }).db, '2026-12-30');
  assert.deepEqual([late.payday!.day, late.payday!.late], ['2026-12-30', true]);
  assert.deepEqual(late.payments.map((p) => [p.day, p.name]), [['2026-12-30', 'Insurer']]); // overdue, so expected today
});

test('left to spend: no figure without a regular salary or a balance', () => {
  const none = leftToSpend(household({ salary: false }).db, '2026-12-20');
  assert.deepEqual([none.left, none.payday], [null, null]);
  const { db } = household();
  db.exec('UPDATE accounts SET balance_minor = NULL');
  const blind = leftToSpend(db, '2026-12-20');
  assert.deepEqual([blind.left, blind.unknown], [null, ['Everyday']]);
});

test('left to spend: finds the salary after its category is renamed', () => {
  const { db } = household(), before = leftToSpend(db, '2026-12-20');
  renameCategory(db, listCategories(db).find((c) => c.name === 'Salary')!.id, 'Gehalt');
  assert.deepEqual(leftToSpend(db, '2026-12-20'), before);
});

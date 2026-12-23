import { test } from 'node:test';
import assert from 'node:assert/strict';
import { briefing } from './briefing.ts';
import { openDb, type Db } from './db.ts';
import { expectedPayments, expectedSchema, markPaid, saveExpected, upcoming } from './expected.ts';
import { createAccount, importRows, listCategories } from './ledger.ts';
import { leftToSpend } from './leftToSpend.ts';
import { planFacts } from './plan.ts';
import { recurring } from './recurring.ts';

function bank() {
  const db = openDb({ path: ':memory:' }), id = createAccount(db, { name: 'Everyday', currency: 'EUR', kind: 'bank' });
  const book = (date: string, amount: number, counterparty: string, description = '') => importRows(db, id, [{ date, amount, currency: 'EUR', counterparty, description }]);
  return { db, id, book };
}
const next = (db: Db, today: string) => expectedPayments(db, today).map((p) => p.next);
const due = (db: Db, today: string, end: string) => upcoming(db, recurring(db, today), today, end).map((e) => [e.day, e.name, e.amount]);

test('expected payments: a booking with the name, near the date and the amount, moves it on; anything else does not', () => {
  const { db, book } = bank();
  saveExpected(db, { name: 'Nord Schutz', amount: 480_00, currency: 'EUR', dueOn: '2027-01-01', every: 12 });
  book('2026-12-28', -480_00, 'Garage Miller'); // another name
  book('2026-12-28', -60_00, 'NORD-SCHUTZ'); // another contract
  book('2026-12-10', -480_00, 'NORD-SCHUTZ'); // too early
  book('2026-12-29', 480_00, 'NORD-SCHUTZ'); // money in
  assert.deepEqual(next(db, '2026-12-30'), ['2027-01-01']);
  assert.deepEqual(next(db, '2027-01-04'), ['2027-01-01'], 'late, and still expected');
  assert.deepEqual(due(db, '2027-01-04', '2027-03-31'), [['2027-01-04', 'Nord Schutz', -480_00]]);
  book('2027-01-04', -512_00, 'NORD-SCHUTZ AG', 'Kfz 2027');
  assert.deepEqual(expectedPayments(db, '2027-01-04').map((p) => [p.next, p.paid]), [['2028-01-01', { day: '2027-01-04', amount: 512_00, name: 'NORD-SCHUTZ AG' }]]);
  assert.deepEqual(due(db, '2027-01-04', '2027-03-31'), []);
});

test('expected payments: once, month ends, missed months, one booking for one payment, and paid by hand', () => {
  const { db, book } = bank();
  saveExpected(db, { name: 'Tax office', amount: 300_00, currency: 'EUR', dueOn: '2026-12-10', every: 0 });
  const rent = saveExpected(db, { name: 'Garage', amount: 50_00, currency: 'EUR', dueOn: '2026-10-31', every: 1 });
  assert.deepEqual(next(db, '2026-12-23'), ['2026-11-30', '2026-12-10'], 'a missing month counts once');
  book('2026-11-30', -50_00, 'Garage'); book('2026-12-11', -300_00, '', 'TAX OFFICE Q4');
  assert.deepEqual(next(db, '2026-12-23'), ['2026-12-31', null]);
  assert.deepEqual(due(db, '2026-12-23', '2027-03-01').map((e) => e[0]), ['2026-12-31', '2027-01-31', '2027-02-28']);
  markPaid(db, rent, '2026-12-31');
  assert.equal(next(db, '2026-12-31').includes('2027-01-31'), true);

  const two = bank();
  for (const amount of [500_00, 480_00]) saveExpected(two.db, { name: 'Insurer', amount, currency: 'EUR', dueOn: '2026-12-01', every: 0 });
  two.book('2026-12-02', -480_00, 'Insurer');
  assert.equal(next(two.db, '2026-12-05').filter((d) => d === null).length, 1);
  markPaid(two.db, expectedPayments(two.db, '2026-12-05').find((p) => p.next)!.id, '2026-12-05');
  assert.equal(expectedPayments(two.db, '2026-12-05').length, 1, 'a single payment is done');

  const ok = { name: 'X', amount: 1, currency: 'EUR', dueOn: '2099-01-01', every: 0 };
  assert.ok(expectedSchema.safeParse(ok).success);
  for (const bad of [{ name: ' - ' }, { amount: -1 }, { dueOn: '2020-01-01' }, { dueOn: '2099-02-30' }, { every: 2 }]) assert.ok(!expectedSchema.safeParse({ ...ok, ...bad }).success, JSON.stringify(bad));
});

test('expected payments count once in the forecast and in left to spend, also when Keel finds the same one itself', () => {
  const { db, id, book } = bank();
  for (let m = 6; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    book(`2026-${mm}-01`, -900_00, 'Landlord'); book(`2026-${mm}-05`, -40_00, 'Gym');
    if (m < 12) book(`2026-${mm}-27`, 3_000_00, 'Employer');
  }
  db.prepare(`UPDATE transactions SET category_id = ? WHERE counterparty = 'Employer'`).run(listCategories(db).find((c) => c.name === 'Salary')!.id);
  db.prepare(`UPDATE accounts SET balance_minor = 200000, balance_currency = 'EUR' WHERE id = ?`).run(id);
  const today = '2026-12-20', before = planFacts(db, today).forecast!, left = leftToSpend(db, today).left!;
  saveExpected(db, { name: 'Car tax', amount: 150_00, currency: 'EUR', dueOn: '2026-12-22', every: 12 });
  saveExpected(db, { name: 'Gym', amount: 40_00, currency: 'EUR', dueOn: '2027-01-06', every: 1 });
  const after = planFacts(db, today).forecast!, l = leftToSpend(db, today);
  assert.equal(after.days.at(-1)!.balance, before.days.at(-1)!.balance - 150_00);
  assert.equal(after.everyday, before.everyday);
  assert.deepEqual(after.events.filter((e) => e.name === 'Gym').map((e) => e.day), ['2027-01-06', '2027-02-06', '2027-03-06']);
  assert.equal(l.left, left - 150_00);
  assert.deepEqual(l.payments.map((p) => [p.name, p.byHand]), [['Car tax', true]]);

  const asks = (day: string) => briefing(db, day).items.filter((i) => i.kind === 'unpaid').map((i) => i.id);
  assert.deepEqual(asks('2026-12-26'), []);
  assert.deepEqual(asks('2026-12-27'), ['unpaid|1|2026-12-22']);
  book('2026-12-28', -152_00, 'Main customs office', 'CAR TAX 2027');
  assert.deepEqual(asks('2026-12-28'), []);
});

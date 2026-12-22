import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { createAccount, importRows } from './ledger.ts';
import { recurring } from './recurring.ts';

test('finds steady payments and income, skips irregular spending and payments that stopped', () => {
  const db = openDb({ path: ':memory:' });
  const id = createAccount(db, { name: 'Bank', currency: 'EUR', kind: 'bank' });
  const rows: { date: string; amount: number; currency: string; counterparty: string; description: string }[] = [];
  const add = (date: string, amount: number, counterparty: string, description = '') => rows.push({ date, amount, currency: 'EUR', counterparty, description });
  for (let m = 1; m <= 11; m++) {
    const mm = String(m).padStart(2, '0');
    add(`2026-${mm}-01`, -900_00, 'Landlord');
    add(`2026-${mm}-27`, 3_000_00, 'Employer GmbH');
    add(`2026-${mm}-15`, m < 10 ? -12_99 : -14_99, 'Netflix', `NETFLIX ${1000 + m}9876`); // price went up in October
    add(`2026-${mm}-0${(m % 7) + 1}`, -(30_00 + m * 900), 'Supermarket'); // monthly-ish but the amount swings
    if (m <= 6) add(`2026-${mm}-20`, -40_00, 'Old gym'); // cancelled after June
  }
  add('2025-12-03', -89_00, 'Car insurance');
  add('2026-12-02', -95_00, 'Car insurance');
  importRows(db, id, rows);

  const found = recurring(db, '2026-12-09');
  const by = Object.fromEntries(found.map((r) => [r.name, r]));
  assert.deepEqual(Object.keys(by).sort(), ['Car insurance', 'Employer GmbH', 'Landlord', 'Netflix']);
  assert.equal(by['Landlord']!.cadence, 'monthly');
  assert.equal(by['Landlord']!.next, '2026-12-02'); // a week overdue: still counted as active
  assert.equal(by['Netflix']!.amount, -14_99);
  assert.equal(by['Netflix']!.previous, -12_99);
  assert.equal(by['Car insurance']!.cadence, 'yearly');
  assert.equal(by['Car insurance']!.monthly, Math.round(-95_00 / 12));
  assert.equal(by['Employer GmbH']!.amount, 3_000_00);
  assert.equal(found[0]!.name, 'Landlord'); // money out first, largest first
  assert.equal(found.at(-1)!.name, 'Employer GmbH');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { createAccount } from './ledger.ts';
import { importTrades } from './holdings.ts';
import { netWorth } from './networth.ts';
import { pickBalance } from '../connectors/enablebanking.ts';

test('net worth adds cash, securities and metals in one currency, converting others', () => {
  const db = openDb({ path: ':memory:' });
  const lunar = createAccount(db, { name: 'Lunar', currency: 'DKK', kind: 'bank' });
  const tr = createAccount(db, { name: 'TR cash', currency: 'EUR', kind: 'broker' });
  createAccount(db, { name: 'Old CSV account', currency: 'DKK', kind: 'bank' });
  db.prepare('UPDATE accounts SET balance_minor = ?, balance_currency = ? WHERE id = ?').run(10_000_00, 'DKK', lunar);
  db.prepare('UPDATE accounts SET balance_minor = ?, balance_currency = ? WHERE id = ?').run(100_00, 'EUR', tr);
  db.prepare("INSERT INTO fx_rates (day, currency, per_eur) VALUES ('2026-01-01', 'DKK', 7.46)").run();
  const pf = createAccount(db, { name: 'Parqet TR', currency: 'EUR', kind: 'broker' });
  db.prepare(`UPDATE accounts SET external_hash = 'parqet' || char(31) || 'pf1' WHERE id = ?`).run(pf);
  importTrades(db, pf, [{ occurredAt: '2026-01-02T10:00:00', type: 'buy', isin: 'X', name: 'World', sharesNano: 1e9, amount: -50000, fees: 0, taxes: 0, currency: 'EUR' }]);
  db.prepare(`INSERT INTO market_values (asset, currency, value_minor, source) VALUES ('X', 'EUR', 60000, 'test')`).run();

  const w = netWorth(db, 'DKK');
  assert.equal(w.cash.total, 10_000_00 + 746_00);
  assert.equal(w.investments.total, 4476_00);
  assert.equal(w.total, 10_000_00 + 746_00 + 4476_00);
  assert.equal(w.approx, true);
  assert.deepEqual(w.noBalance, ['Old CSV account']); // the Parqet portfolio account is not a cash account
});

test('pickBalance prefers booked balances and keeps the sign', () => {
  assert.deepEqual(pickBalance([
    { balance_amount: { amount: '120.00', currency: 'EUR' }, balance_type: 'ITAV' },
    { balance_amount: { amount: '-15.50', currency: 'EUR' }, balance_type: 'CLBD', reference_date: '2026-11-17' },
  ]), { amount: -1550, currency: 'EUR', at: '2026-11-17' });
  assert.equal(pickBalance([]), null);
});

test('manual assets add to net worth, debts subtract, and each day keeps one figure', async () => {
  const { addManual, updateManual } = await import('./manual.ts');
  const { recordNetWorth, netWorthHistory } = await import('./networth.ts');
  const db = openDb({ path: ':memory:' });
  const bank = createAccount(db, { name: 'Bank', currency: 'EUR', kind: 'bank' });
  db.prepare('UPDATE accounts SET balance_minor = ?, balance_currency = ? WHERE id = ?').run(5_000_00, 'EUR', bank);
  addManual(db, { name: 'Flat', kind: 'property', value: 300_000_00, currency: 'EUR', asOf: '2026-12-01' });
  const loan = addManual(db, { name: 'Mortgage', kind: 'mortgage', value: 200_000_00, currency: 'EUR', asOf: '2026-12-01' });

  const w = netWorth(db, 'EUR');
  assert.equal(w.other.total, 300_000_00);
  assert.equal(w.debts.total, 200_000_00);
  assert.equal(w.total, 5_000_00 + 300_000_00 - 200_000_00);

  recordNetWorth(db, '2026-12-08');
  updateManual(db, loan, 199_000_00, '2026-12-09');
  recordNetWorth(db, '2026-12-09');
  recordNetWorth(db, '2026-12-09'); // later the same day: replaces, never adds a second point
  assert.deepEqual(netWorthHistory(db).map((d) => [d.day, d.total, d.debts]), [
    ['2026-12-08', 105_000_00, 200_000_00],
    ['2026-12-09', 106_000_00, 199_000_00],
  ]);
});

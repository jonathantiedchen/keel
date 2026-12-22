import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { createAccount, deleteAccount, importRows, listAccounts, listTransactions } from './ledger.ts';
import { cashFlow } from './summary.ts';
import { decideReconciliation, reviewReconciliation } from './reconciliation.ts';
import { excludedAccounts, setExcluded } from './excluded.ts';
import { recurring } from './recurring.ts';

const row = (date: string, amount: number, counterparty: string) => ({ date, amount, currency: 'DKK', counterparty, description: '' });

test('an excluded account is left out of everything; money moved to it counts as spending', () => {
  const db = openDb({ path: ':memory:' });
  const mine = createAccount(db, { name: 'Mine', currency: 'DKK', kind: 'bank' });
  const shared = createAccount(db, { name: 'Shared', currency: 'DKK', kind: 'bank' });
  importRows(db, mine, [row('2026-10-01', 3000000, 'Employer'), row('2026-10-02', -800000, 'To shared')]);
  importRows(db, shared, [row('2026-10-02', 800000, 'From me'), row('2026-10-02', 800000, 'Partner'), row('2026-10-03', -1600000, 'Landlord')]);
  const [link] = reviewReconciliation(db).candidates.filter((l) => l.kind === 'transfer' && l.transactionId === listTransactions(db, { query: 'To shared' }).items[0]!.id);
  decideReconciliation(db, 'transfer', link!.transactionId, link!.targetId, true);
  const month = () => { const m = cashFlow(db, '2026-10', '2026-10')[0]!; return { income: m.income, spending: m.spending }; };
  assert.deepEqual(month(), { income: 3800000, spending: 1600000 }, 'both accounts: the partner\'s share is income, the whole rent is spending');

  setExcluded(db, shared, true);
  assert.deepEqual(month(), { income: 3000000, spending: 800000 }, 'only my account: what I moved to the shared account is my spending');
  assert.deepEqual(listTransactions(db).items.map((t) => t.counterparty).sort(), ['Employer', 'To shared']);
  assert.equal(listTransactions(db, { query: 'To shared' }).items[0]!.transferPeerId, null, 'no longer shown as a transfer');
  assert.deepEqual(listTransactions(db, { uncategorised: true }).items.map((t) => t.counterparty).sort(), ['Employer', 'To shared'], 'it needs a category now');
  assert.equal(listTransactions(db, { accountId: shared }).total, 3, 'opened on purpose, its bookings are still there');
  assert.equal(reviewReconciliation(db).candidates.length, 0);
  assert.deepEqual(recurring(db), []);
  assert.equal(listAccounts(db).find((a) => a.id === shared)!.excluded, 1);

  setExcluded(db, shared, false);
  assert.deepEqual(month(), { income: 3800000, spending: 1600000 }, 'included again, everything is back');
  setExcluded(db, shared, true);
  deleteAccount(db, shared);
  assert.deepEqual(excludedAccounts(db), [], 'a deleted account leaves the list: ids are reused');
});

test('securities bought on an excluded broker account are not invested', async () => {
  const { importTrades } = await import('./holdings.ts');
  const db = openDb({ path: ':memory:' });
  const broker = createAccount(db, { name: 'Joint depot', currency: 'DKK', kind: 'broker' });
  importTrades(db, broker, [{ occurredAt: '2026-10-05T10:00:00', type: 'buy', isin: 'DK0000000001', name: 'Fund', sharesNano: 1e9, amount: -500000, fees: 0, taxes: 0, currency: 'DKK' }]);
  importRows(db, createAccount(db, { name: 'Mine', currency: 'DKK', kind: 'bank' }), [row('2026-10-01', 3000000, 'Employer')]);
  assert.equal(cashFlow(db, '2026-10', '2026-10')[0]!.invested, 500000);
  setExcluded(db, broker, true);
  assert.equal(cashFlow(db, '2026-10', '2026-10')[0]!.invested, 0);
});

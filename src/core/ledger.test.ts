import { decideReconciliation, reviewReconciliation } from './reconciliation.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { categoriesByOriginal, createAccount, createCategory, createRule, deleteAccount, importRows, listAccounts, listCategories, listRules, listTransactions, renameCategory, setCategory, topCounterparties, updateAccount } from './ledger.ts';
import { cashFlow, monthBounds, monthOf } from './summary.ts';
import { importTrades } from './holdings.ts';
import { addPhysical } from './physical.ts';
import type { BankRow } from './csv.ts';

const row = (date: string, amount: number, counterparty: string, description = ''): BankRow => ({ date, amount, currency: 'EUR', counterparty, description });
const cat = (db: ReturnType<typeof openDb>, name: string) => listCategories(db).find((c) => c.name === name)!.id;

function confirmTransfers(db: ReturnType<typeof openDb>) {
  const matches=reviewReconciliation(db).candidates.filter(l=>l.kind==='transfer');
  for(const l of matches) decideReconciliation(db,l.kind,l.transactionId,l.targetId,true);
  return matches.length;
}

function setup() {
  const db = openDb({ path: ':memory:' });
  const bank = createAccount(db, { name: 'Giro', currency: 'EUR', kind: 'bank' });
  const broker = createAccount(db, { name: 'Trade Republic', currency: 'EUR', kind: 'broker' });
  return { db, bank, broker };
}

test('re-importing an overlapping export skips duplicates but keeps identical same-day rows', () => {
  const { db, bank } = setup();
  const rows = [row('2026-11-02', -350, 'Café'), row('2026-11-02', -350, 'Café'), row('2026-11-03', -1000, 'Shop')];
  assert.equal(importRows(db, bank, rows).inserted, 3);
  const again = importRows(db, bank, [...rows, row('2026-11-04', -500, 'New')]);
  assert.deepEqual([again.inserted, again.duplicates], [1, 3]);
});

test('rules categorise, the newest rule wins, and manual choices survive', () => {
  const { db, bank } = setup();
  importRows(db, bank, [row('2026-11-01', 325000, 'ACME GmbH', 'Gehalt'), row('2026-11-02', -4567, 'REWE Markt')]);
  createRule(db, { field: 'counterparty', pattern: 'acme', categoryId: cat(db, 'Salary') });
  createRule(db, { field: 'any', pattern: 'rewe', categoryId: cat(db, 'Shopping') });
  createRule(db, { field: 'any', pattern: 'REWE', categoryId: cat(db, 'Groceries') });
  const byName = () => Object.fromEntries(listTransactions(db).items.map((t) => [t.counterparty, t.categoryName]));
  assert.deepEqual(byName(), { 'ACME GmbH': 'Salary', 'REWE Markt': 'Groceries' });

  const rewe = listTransactions(db, { query: 'REWE' }).items[0]!;
  setCategory(db, rewe.id, cat(db, 'Dining out'));
  createRule(db, { field: 'any', pattern: 'markt', categoryId: cat(db, 'Shopping') });
  assert.equal(byName()['REWE Markt'], 'Dining out');
  setCategory(db, rewe.id, null);
  assert.equal(byName()['REWE Markt'], 'Shopping');
});

test('the most specific rule wins: a shopping centre rule does not override the shops in it', () => {
  const { db, bank } = setup();
  importRows(db, bank, [row('2026-06-01', -50000, 'Uniqlo Storcenter'), row('2026-06-02', -12000, 'Storcenter'), row('2026-06-03', -9900, 'LIDLSTORCENTER')]);
  createRule(db, { field: 'counterparty', pattern: 'Uniqlo Storcenter', categoryId: cat(db, 'Shopping') });
  createRule(db, { field: 'counterparty', pattern: 'LIDLSTORCENTER', categoryId: cat(db, 'Groceries') });
  createRule(db, { field: 'counterparty', pattern: 'Storcenter', categoryId: cat(db, 'Dining out') }); // newer, but broader
  const by = Object.fromEntries(listTransactions(db).items.map((t) => [t.counterparty, t.categoryName]));
  assert.deepEqual(by, { 'Uniqlo Storcenter': 'Shopping', 'Storcenter': 'Dining out', 'LIDLSTORCENTER': 'Groceries' });
});

test('a rule made from a booking takes over the bookings set by hand to the same category, once', () => {
  const { db, bank } = setup();
  importRows(db, bank, [row('2026-11-01', -4567, 'BAGERHUSET A/'), row('2026-11-08', -3200, 'Bagerhuset A/'), row('2026-11-09', -900, 'Bagerhuset A/')]);
  const [a, b, c] = listTransactions(db).items.sort((x, y) => x.bookedOn.localeCompare(y.bookedOn));
  setCategory(db, a!.id, cat(db, 'Dining out'));
  setCategory(db, b!.id, cat(db, 'Dining out'));
  setCategory(db, c!.id, cat(db, 'Groceries')); // set by hand to something else: stays
  const first = createRule(db, { field: 'counterparty', pattern: 'BAGERHUSET A/', categoryId: cat(db, 'Dining out') });
  const again = createRule(db, { field: 'counterparty', pattern: 'bagerhuset a/ ', categoryId: cat(db, 'Dining out') });
  assert.equal(again.id, first.id);
  assert.equal((db.prepare('SELECT count(*) AS n FROM rules').get() as { n: number }).n, 1);
  const src = Object.fromEntries(listTransactions(db).items.map((t) => [t.id, [t.categoryName, t.categorySource]]));
  assert.deepEqual(src[a!.id], ['Dining out', 'rule']);
  assert.deepEqual(src[b!.id], ['Dining out', 'rule']);
  assert.deepEqual(src[c!.id], ['Groceries', 'manual']);
});

test('cash flow: transfers are neutral, invested is what was actually bought', () => {
  const { db, bank, broker } = setup();
  const savings = createAccount(db, { name: 'Savings', currency: 'EUR', kind: 'bank' });
  importRows(db, bank, [
    row('2026-11-01', 300000, 'ACME GmbH'),
    row('2026-11-02', -120000, 'Landlord'),
    row('2026-11-03', -50000, 'Trade Republic'),
    row('2026-11-04', -20000, 'Me'),
  ]);
  importRows(db, broker, [row('2026-11-04', 50000, 'Giro'), row('2026-11-05', -50000, 'Buy IE00B4L5Y983')]);
  const r = importRows(db, savings, [row('2026-11-05', 20000, 'Giro')]);
  assert.equal(r.transfers, 0);
  assert.equal(confirmTransfers(db), 2);
  createRule(db, { field: 'counterparty', pattern: 'acme', categoryId: cat(db, 'Salary') });
  createRule(db, { field: 'counterparty', pattern: 'landlord', categoryId: cat(db, 'Housing') });

  // Moving 500 to the broker is not investing; the 400 bought there is (the broker's cash legs are left out).
  importTrades(db, broker, [{ occurredAt: '2026-11-05T10:00:00', type: 'buy', isin: 'IE00B4L5Y983', name: 'World', sharesNano: 1e9, amount: -40000, fees: 100, taxes: 0, currency: 'EUR' }]);
  addPhysical(db, { name: 'Bar', metal: 'gold', pieces: 1, weightMg: 10_000, purity: 9999, boughtOn: '2026-11-20', cost: 15000, currency: 'EUR' });

  const [m] = cashFlow(db, '2026-11', '2026-11');
  assert.ok(m);
  assert.deepEqual(
    { income: m.income, spending: m.spending, leftOver: m.leftOver, invested: m.invested, kept: m.kept, uncategorised: m.uncategorised, approx: m.approx },
    { income: 300000, spending: 120000, leftOver: 180000, invested: 55000, kept: 125000, uncategorised: 0, approx: false },
  );
  assert.equal(m.savingsRate, 0.6);
  assert.equal(m.byCategory[0]!.name, 'Housing');
  assert.throws(() => cashFlow(db, '2026-13', '2026-11'));
});

test('renaming, changing kind and deleting an account; its transfers become ordinary bookings', () => {
  const { db, bank, broker } = setup();
  importRows(db, bank, [row('2026-11-05', -50000, 'Trade Republic')]);
  importRows(db, broker, [row('2026-11-05', 50000, 'Giro')]);
  confirmTransfers(db);
  db.prepare(`INSERT INTO trades (account_id, occurred_at, type, isin, name, shares_nano, amount_minor, currency, fingerprint) VALUES (?, '2026-11-05', 'buy', 'X', 'X', 1, -1, 'EUR', 'h')`).run(broker);
  assert.ok(listTransactions(db, { accountId: bank }).items[0]!.transferPeerId);
  updateAccount(db, broker, { name: ' TR ', kind: 'bank' });
  assert.deepEqual(listAccounts(db).find((a) => a.id === broker), { id: broker, name: 'TR', currency: 'EUR', kind: 'bank', transactions: 1, trades: 1, lastBooked: '2026-11-05', bank: null, excluded: 0 });
  assert.deepEqual(deleteAccount(db, broker), { transactions: 1 });
  assert.deepEqual(listAccounts(db).map((a) => a.id), [bank]);
  assert.equal((db.prepare('SELECT count(*) AS n FROM trades').get() as { n: number }).n, 0); // its trades go with it
  assert.equal(listTransactions(db).items[0]!.transferPeerId, null);
  assert.throws(() => deleteAccount(db, broker), /No account/);
});

test('uncategorised money in and out are separate category totals, not netted', () => {
  const { db, bank } = setup();
  importRows(db, bank, [row('2026-11-01', 100000, 'Someone'), row('2026-11-02', -30000, 'Shop'), row('2026-11-03', -20000, 'Other shop')]);
  const [m] = cashFlow(db, '2026-11', '2026-11');
  assert.deepEqual(m!.byCategory.map((c) => [c.name, c.amount]), [['Uncategorised spending', -50000], ['Uncategorised income', 100000]]);
});

test('top counterparties: spending only, grouped ignoring case, transfers left out', () => {
  const { db, bank, broker } = setup();
  importRows(db, bank, [row('2026-11-01', -1000, 'REWE'), row('2026-11-02', -500, 'rewe'), row('2026-11-03', -3000, 'Rent'), row('2026-11-04', 9000, 'ACME'), row('2026-11-05', -2000, 'Trade Republic')]);
  importRows(db, broker, [row('2026-11-05', 2000, 'Giro')]);
  confirmTransfers(db);
  assert.deepEqual(topCounterparties(db, '2026-11-01', '2026-11-30', 'EUR').map((t) => [t.name, t.amount, t.count]), [['Rent', 3000, 1], ['REWE', 1500, 2]]);
});

test('a transfer between currencies is proposed at the ECB rate and paired only after review', () => {
  const db = openDb({ path: ':memory:' });
  const lunar = createAccount(db, { name: 'Lunar', currency: 'DKK', kind: 'bank' });
  const tr = createAccount(db, { name: 'TR', currency: 'EUR', kind: 'broker' });
  const put = db.prepare('INSERT INTO fx_rates (day, currency, per_eur) VALUES (?, ?, ?)');
  put.run('2026-09-11', 'DKK', 7.4748); // Friday; the Monday transfer uses it if Monday is missing
  put.run('2026-11-06', 'DKK', 7.46);
  importRows(db, lunar, [
    { date: '2026-09-14', amount: -751300, currency: 'DKK', counterparty: '', description: 'Me' }, // 7.513 per EUR: +0.5 %
    { date: '2026-11-06', amount: -100000, currency: 'DKK', counterparty: 'Shop', description: '' }, // nothing arrives
  ]);
  importRows(db, tr, [
    { date: '2026-09-14', amount: 100000, currency: 'EUR', counterparty: '', description: '' },
    { date: '2026-11-07', amount: 10000, currency: 'EUR', counterparty: '', description: '' }, // 746 DKK worth, not 1000
    { date: '2026-11-07', amount: 13550, currency: 'EUR', counterparty: '', description: '' }, // 1.1 % more than was sent: not a transfer
  ]);
  confirmTransfers(db);
  const paired = listTransactions(db).items.filter((t) => t.transferPeerId !== null).map((t) => [t.accountName, t.amount]);
  assert.deepEqual(paired.sort(), [['Lunar', -751300], ['TR', 100000]]);
  // The transfer itself is neutral: not spending, not investing.
  const [dkk] = cashFlow(db, '2026-09', '2026-09', 'DKK');
  assert.deepEqual([dkk!.spending, dkk!.invested], [0, 0]);
  // A sale in EUR shows in the DKK summary at the ECB rate of its day, marked approximate.
  importTrades(db, tr, [{ occurredAt: '2026-11-06T09:00:00', type: 'sell', isin: 'X', name: '', sharesNano: 1e9, amount: 10000, fees: 0, taxes: 0, currency: 'EUR' }]);
  const [nov] = cashFlow(db, '2026-11', '2026-11', 'DKK');
  assert.deepEqual([nov!.invested, nov!.approx], [-74600, true]);
});

test('months can start on payday: a salary on the 28th belongs to the next month', () => {
  const { db, bank } = setup();
  importRows(db, bank, [row('2026-10-28', 300000, 'Employer'), row('2026-11-03', -50000, 'Shop'), row('2026-11-27', -10000, 'Shop'), row('2026-11-28', 300000, 'Employer')]);
  assert.deepEqual(cashFlow(db, '2026-11', '2026-11', 'EUR', 1).map((m) => [m.month, m.income, m.spending]), [['2026-11', 300000, 60000]]);
  assert.deepEqual(cashFlow(db, '2026-11', '2026-12', 'EUR', 28).map((m) => [m.month, m.income, m.spending]), [['2026-11', 300000, 60000], ['2026-12', 300000, 0]]);
  assert.deepEqual(monthBounds('2026-01', '2026-03', 26), ['2025-12-26', '2026-03-25']);
  assert.equal(monthOf('2026-12-30', 26), '2027-01');
});

test('transactions filter by direction, amount size, currency and how they were categorised', () => {
  const db = openDb({ path: ':memory:' });
  const a = createAccount(db, { name: 'Giro', currency: 'EUR', kind: 'bank' });
  importRows(db, a, [row('2026-11-01', -1200, 'REWE'), row('2026-11-02', 250000, 'Employer'), row('2026-11-03', -45000, 'Landlord')]);
  createRule(db, { field: 'counterparty', pattern: 'rewe', categoryId: cat(db, 'Groceries') });
  setCategory(db, listTransactions(db).items.find((t) => t.counterparty === 'Landlord')!.id, cat(db, 'Housing'));
  const names = (f: Parameters<typeof listTransactions>[1]) => listTransactions(db, f).items.map((t) => t.counterparty).sort();
  assert.deepEqual(names({ direction: 'out' }), ['Landlord', 'REWE']);
  assert.deepEqual(names({ minAmount: 10000, maxAmount: 300000 }), ['Employer', 'Landlord']);
  assert.deepEqual(names({ source: 'manual' }), ['Landlord']);
  assert.deepEqual(names({ source: 'rule' }), ['REWE']);
  assert.deepEqual(names({ currency: 'dkk' }), []);
});

test('categories: renaming keeps bookings, rules and the name it was made with; a name is used once', () => {
  const db = openDb({ path: ':memory:' }), find = (n: string) => listCategories(db).find((c) => c.name === n)!;
  const account = createAccount(db, { name: 'Everyday', currency: 'EUR', kind: 'bank' }), groceries = find('Groceries').id;
  importRows(db, account, [{ date: '2026-12-01', amount: -20_00, currency: 'EUR', counterparty: 'Corner shop', description: '' }]);
  createRule(db, { field: 'counterparty', pattern: 'corner shop', categoryId: groceries });
  renameCategory(db, groceries, ' Food ');
  assert.deepEqual([listTransactions(db).items[0]!.categoryName, listRules(db)[0]!.categoryName], ['Food', 'Food']);
  renameCategory(db, groceries, 'FOOD'); // the same category, only the capitals change
  assert.equal(categoriesByOriginal(db).find((c) => c.id === groceries)!.original, 'Groceries');

  const pets = createCategory(db, { name: 'Pets', kind: 'expense' });
  assert.throws(() => createCategory(db, { name: 'food', kind: 'expense' }), /already used/);
  assert.throws(() => renameCategory(db, pets, 'housing'), /already used/);
  assert.throws(() => renameCategory(db, pets, 'Uncategorised spending'), /not possible/);
  assert.throws(() => renameCategory(db, 9999, 'Garden'), /No category/);

  // Made again after a rename: both mean groceries, and the one still called that comes last.
  const again = createCategory(db, { name: 'Groceries', kind: 'expense' });
  assert.equal(new Map(categoriesByOriginal(db).map((c) => [c.original, c.id])).get('Groceries'), again);
});

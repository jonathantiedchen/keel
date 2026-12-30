import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../core/db.ts';
import { createAccount } from '../core/ledger.ts';
import { importTrades } from '../core/holdings.ts';
import { putSetting } from './client.ts';
import { applyChanges, proposals } from './fixes.ts';
import { costsSchema, fundCosts, insideFunds, percent, saveCosts } from './funds.ts';

const A = 'IE0000000001', B = 'IE0000000002', STOCK = 'US0000000003', GOLD = 'DE0000000004';
const report = (isin: string, cost: string | null, holdings: { name: string; weight: number }[]) => JSON.stringify({ isin, name: isin, fetchedAt: '', asOf: null, cost, risk: 4, index: null, goal: null, distribution: null, size: null, swap: false, holdings, countries: [], sectors: [], documents: [] });

/** World fund 6,000.00, Europe fund 2,000.00, one share 1,000.00, gold 1,000.00. */
function ledger() {
  const db = openDb({ path: ':memory:' }), broker = createAccount(db, { name: 'Broker', currency: 'EUR', kind: 'broker' });
  const held: [string, string, number][] = [[A, 'MSCI World USD (Acc)', 600000], [B, 'Europe Shares ETF', 200000], [STOCK, 'Northwind', 100000], [GOLD, 'Physical Gold ETC', 100000]];
  importTrades(db, broker, held.map(([isin, name, v]) => ({ occurredAt: '2026-08-10T10:00:00', type: 'buy' as const, isin, name, sharesNano: 1e9, amount: -v, fees: 0, taxes: 0, currency: 'EUR' })));
  for (const [isin, , v] of held) db.prepare(`INSERT INTO market_values (asset, currency, value_minor, source) VALUES (?, 'EUR', ?, 'test')`).run(isin, v);
  return db;
}

test('yearly fund costs: from the report, the own figure wins, unknown ones stay out of the rate', () => {
  const db = ledger();
  assert.deepEqual([fundCosts(db).funds.map((f) => f.isin).sort(), fundCosts(db).known, fundCosts(db).rate], [[GOLD, A, B].sort(), 0, null], 'the share is no fund');
  putSetting(db, `fund_report:${A}`, report(A, '0.20%', []));
  assert.deepEqual([fundCosts(db).perYear, fundCosts(db).rate], [1200, 0.002]);
  saveCosts(db, { [B]: 0.4 });
  assert.deepEqual([fundCosts(db).perYear, fundCosts(db).known, fundCosts(db).rate], [2000, 2, 0.0025]);
  saveCosts(db, { [A]: 0 });
  assert.equal(fundCosts(db).perYear, 800, 'free is a figure too');
  saveCosts(db, { [A]: null });
  assert.equal(fundCosts(db).perYear, 2000, 'back to the report, the other one kept');
  assert.deepEqual(['0,07 % p.a.', '1%', 'n/a', null].map(percent), [0.07, 1, null, null]);
  for (const bad of [{ [A]: -1 }, { [A]: 21 }, { nonsense: 1 }]) assert.ok(!costsSchema.safeParse(bad).success);
});

test('Keely saves a cost only for a fund that is held, after a Yes', () => {
  const db = ledger(), want = (pattern: string, amount: string) => ({ kind: 'set_fund_cost', pattern, name: 'x', amount });
  const p = proposals(db, [want(A.toLowerCase(), '0.20'), want(A, '0.3'), want(STOCK, '0.2'), want('IE0000000009', '0.2'), want(B, '25'), want(B, '0,2')]);
  assert.deepEqual(p.map((x) => x.summary), ['Yearly cost of MSCI World USD (Acc): 0.2 %']);
  assert.equal(fundCosts(db).known, 0, 'nothing before the Yes');
  applyChanges(db, p);
  assert.equal(fundCosts(db).perYear, 1200);
  assert.deepEqual(proposals(db, [want(A, '0.2')]), [], 'already so');
  assert.equal(proposals(db, [want(A, '0.25')])[0]!.summary, 'Yearly cost of MSCI World USD (Acc): 0.2 % → 0.25 %');
});

test('inside all funds: one company across funds, share classes and a share held directly', () => {
  const db = ledger();
  assert.equal(insideFunds(db), null, 'no report yet');
  putSetting(db, `fund_report:${A}`, report(A, null, [{ name: 'Northwind Inc. Class A', weight: 5 }, { name: 'Northwind Inc. Class C', weight: 5 }, { name: 'Contoso Corp', weight: 4 }]));
  const one = insideFunds(db)!;
  assert.deepEqual(one.missing, ['Europe Shares ETF'], 'gold has no companies in it');
  putSetting(db, `fund_report:${B}`, report(B, null, [{ name: 'CONTOSO CORPORATION', weight: 10 }]));
  const d = insideFunds(db)!;
  // Northwind: 10 % of 6,000 + 1,000 directly; Contoso: 4 % of 6,000 + 10 % of 2,000.
  assert.deepEqual(d.companies.map((c) => [c.value, c.share, c.via.length, c.direct]), [[160000, 0.16, 1, true], [44000, 0.044, 2, false]]);
  assert.deepEqual([d.total, d.compared, d.missing], [1000000, { funds: 2, value: 800000, listed: 104000 }, []]);
});

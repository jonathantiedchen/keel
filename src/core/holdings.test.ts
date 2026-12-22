import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { createAccount } from './ledger.ts';
import { importTrades, isPytrExport, listTrades, portfolioSummary, positions, readPytrExport, sharesToDecimal, tradingActivity } from './holdings.ts';

const WORLD = 'IE00B4L5Y983';
const line = (o: object) => JSON.stringify(o);
// Shaped like `pytr export_transactions --format json --lang en`.
const exportText = [
  line({ Date: '2026-09-02T10:00:00', Type: 'Buy', Value: -500.0, Note: 'iShares Core MSCI World', ISIN: WORLD, Shares: 5.123456, Fees: -1.0, Taxes: null }),
  line({ Date: '2026-10-02T10:00:00', Type: 'Buy', Value: -250.5, Note: 'iShares Core MSCI World', ISIN: WORLD, Shares: 2.5, Fees: 0, Taxes: null }),
  line({ Date: '2026-10-15T09:00:00', Type: 'Dividend', Value: 3.21, Note: 'iShares Core MSCI World', ISIN: WORLD, Shares: 7.623456, Fees: null, Taxes: -0.4 }),
  line({ Date: '2026-11-03T12:30:00', Type: 'Sell', Value: 400.0, Note: 'iShares Core MSCI World', ISIN: WORLD, Shares: 3.811728, Fees: -1.0, Taxes: -5.0 }),
  line({ Date: '2026-11-04T08:00:00', Type: 'Deposit', Value: 1000.0, Note: 'Einzahlung', ISIN: null, Shares: null }),
  line({ Date: '2026-11-05T08:00:00', Type: 'Interest', Value: 2.5, Note: 'Zinsen', ISIN: null, Shares: null }),
  '',
].join('\n');

test('reads a pytr export: securities rows only, signs and exact units', () => {
  assert.ok(isPytrExport(exportText));
  assert.ok(!isPytrExport('Datum;Betrag\n'));
  const { rows, skipped, errors } = readPytrExport(exportText, 'EUR');
  assert.deepEqual([rows.length, skipped, errors], [4, 2, []]);
  assert.deepEqual(rows[0], { occurredAt: '2026-09-02T10:00:00', type: 'buy', isin: WORLD, name: 'iShares Core MSCI World', sharesNano: 5_123_456_000, amount: -50000, fees: 100, taxes: 0, currency: 'EUR' });
  assert.equal(rows[3]!.amount, 40000);
});

test('refuses a German-language export and broken lines with line numbers', () => {
  const { rows, errors } = readPytrExport([line({ Datum: '2026-09-02', Typ: 'Kauf', Wert: -1 }), 'nope'].join('\n'), 'EUR');
  assert.equal(rows.length, 0);
  assert.deepEqual(errors.map((e) => e.line), [1, 2]);
  assert.match(errors[0]!.message, /--lang en/);
});

test('positions at average cost, realised gain, dividends, activity per month, re-import without duplicates', () => {
  const db = openDb({ path: ':memory:' });
  const tr = createAccount(db, { name: 'Trade Republic', currency: 'EUR', kind: 'broker' });
  const { rows } = readPytrExport(exportText, 'EUR');
  assert.deepEqual(importTrades(db, tr, rows), { inserted: 4, duplicates: 0 });
  assert.deepEqual(importTrades(db, tr, rows), { inserted: 0, duplicates: 4 });

  const [p] = positions(db);
  // Bought 7.623456 shares for 750.50; sold exactly half, so half the cost (375.25) goes with them.
  assert.equal(p!.shares, '3.811728');
  assert.equal(p!.invested, 37525);
  assert.equal(p!.realised, 40000 - 37525);
  assert.equal(p!.dividends, 321);
  assert.equal(p!.needsCheck, false);

  assert.deepEqual(tradingActivity(db, '2026-09', '2026-11').map((m) => [m.month, m.bought, m.sold, m.dividends, m.buys, m.sells, m.fees]), [
    ['2026-09', 50000, 0, 0, 1, 0, 100],
    ['2026-10', 25050, 0, 321, 1, 0, 0],
    ['2026-11', 0, 40000, 0, 0, 1, 100],
  ]);
  assert.deepEqual(listTrades(db, { isin: WORLD.toLowerCase(), from: '2026-10-01' }).map((t) => [t.type, t.shares]), [['sell', '3.811728'], ['dividend', '7.623456'], ['buy', '2.5']]);
});

test('selling more than was bought is flagged instead of going negative', () => {
  const db = openDb({ path: ':memory:' });
  const tr = createAccount(db, { name: 'TR', currency: 'EUR', kind: 'broker' });
  importTrades(db, tr, readPytrExport(line({ Date: '2026-11-01', Type: 'Sell', Value: 10, ISIN: WORLD, Shares: 1 }), 'EUR').rows);
  const [p] = positions(db);
  assert.deepEqual([p!.shares, p!.invested, p!.needsCheck], ['0', 0, true]);
});

test('sharesToDecimal is exact', () => {
  assert.deepEqual([sharesToDecimal(0), sharesToDecimal(1_500_000_000), sharesToDecimal(123), sharesToDecimal(-2_000_000_001)], ['0', '1.5', '0.000000123', '-2.000000001']);
});

test('portfolio summary: total return is unrealised + realised + dividends on the money still invested', () => {
  const pos = (o: Partial<Parameters<typeof portfolioSummary>[0][number]>) => ({
    isin: 'X', name: '', currency: 'EUR', sharesNano: 0, shares: '0', invested: 0, realised: 0, dividends: 0, trades: 1,
    firstTrade: '', lastTrade: '', needsCheck: false, value: null, quotedAt: null, dayGain: null, dayStart: null, lots: [], ...o,
  });
  const held = pos({ sharesNano: 1e9, invested: 10000, value: 9500, dividends: 100 });
  const sold = pos({ realised: 3000 });
  const [s] = portfolioSummary([held, sold]);
  // Bought for 100 + (sold position) cost c, sold for c + 30: 70 still in securities, worth 95, plus 1 dividend.
  assert.deepEqual([s!.value, s!.unrealised, s!.netInvested, s!.totalReturn], [9500, -500, 7000, 2600]);
  assert.equal(s!.totalReturnRate!.toFixed(4), (2600 / 7000).toFixed(4));
  // An open position without a price makes value and return unknown instead of wrong.
  assert.deepEqual(portfolioSummary([held, pos({ sharesNano: 1e9, invested: 500 })]).map((x) => [x.value, x.totalReturn]), [[null, null]]);
});

test('open lots: sales take the oldest shares first, the rest keep their own cost', () => {
  const db = openDb({ path: ':memory:' });
  const tr = createAccount(db, { name: 'TR', currency: 'EUR', kind: 'broker' });
  const t = (Date: string, Type: string, Value: number, Shares: number) => line({ Date, Type, Value, Note: 'Apple', ISIN: 'US0378331005', Shares, Fees: 0, Taxes: null });
  importTrades(db, tr, readPytrExport([
    t('2026-01-01T10:00:00', 'Buy', -100, 1), t('2026-02-01T10:00:00', 'Buy', -300, 2),
    t('2026-03-01T10:00:00', 'Sell', 180, 2), t('2026-04-01T10:00:00', 'Buy', -200, 1),
  ].join('\n'), 'EUR').rows);
  const [p] = positions(db);
  // Sold 2: the January share and one of the two February shares. Left: one February share (cost 150) and the April one.
  assert.deepEqual(p!.lots.map((l) => [l.boughtAt.slice(0, 10), l.shares, l.cost]), [['2026-02-01', '1', 15000], ['2026-04-01', '1', 20000]]);
  // The sale itself: 2 of 3 shares that cost 400 together, sold for 180.
  const sell = listTrades(db).find((x) => x.type === 'sell')!;
  assert.deepEqual([sell.amount, sell.cost, sell.amount - sell.cost!], [18000, 26666, -8666]);
  assert.equal(listTrades(db).find((x) => x.type === 'buy')!.cost, null);
});

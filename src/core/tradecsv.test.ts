import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTradeCsv, previewTradeCsv, readTradeCsv } from './tradecsv.ts';

// German broker export with a type column, separate fees and a cash line.
const GERMAN = [
  'Datum;Uhrzeit;Typ;Wertpapier;ISIN;Stück;Kurs;Betrag;Gebühren;Steuern;Währung',
  '03.11.2026;;Kauf;Apple Inc.;US0378331005;2;180,00;-361,00;1,00;;EUR',
  '05.11.2026;;Verkauf;Apple Inc.;US0378331005;1;190,00;188,00;1,00;1,00;EUR',
  '06.11.2026;;Einzahlung;;;;;500,00;;;EUR',
  '07.11.2026;;Ausschüttung;iShares Core MSCI World;IE00B4L5Y983;10;;3,21;;0,40;EUR',
].join('\n');

test('broker CSV: types in German, sales before buys, cash left out', () => {
  assert.equal(isTradeCsv(GERMAN), true);
  assert.equal(isTradeCsv('Date,Amount,Description\n2026-11-01,-5,Coffee\n'), false);
  const r = readTradeCsv(GERMAN, 'EUR');
  assert.deepEqual(r.rows.map((t) => [t.occurredAt, t.type, t.isin, t.sharesNano / 1e9, t.amount, t.fees, t.taxes]), [
    ['2026-11-03', 'buy', 'US0378331005', 2, -36100, 100, 0],
    ['2026-11-05', 'sell', 'US0378331005', 1, 18800, 100, 100],
    ['2026-11-07', 'dividend', 'IE00B4L5Y983', 10, 321, 0, 40],
  ]);
  assert.equal(r.skipped, 1);
});

test('broker CSV without a type or amount: sign and shares × price decide, fees added when listed apart', () => {
  const csv = 'Trade Date,Symbol,ISIN,Quantity,Price,Commission\n2026-11-03 14:05,AAPL,US0378331005,-2,180.50,1.00\n';
  const p = previewTradeCsv(csv, 'USD');
  assert.ok(p.issues.some((i) => i.field === 'type' && i.level === 'warning'));
  // No amount and no type: the negative share count marks a sale; shares × price gives what it brought in.
  assert.deepEqual(p.rows.map((t) => [t.type, t.amount]), [['sell', 36100]]);
  const withType = 'Trade Date,Side,ISIN,Quantity,Price,Commission\n2026-11-03 14:05,BUY,US0378331005,2,180.50,1.00\n';
  const r = readTradeCsv(withType, 'USD', { header: 0, columns: { date: 0, type: 1, isin: 2, shares: 3, price: 4, fees: 5 }, feesIncluded: false });
  assert.deepEqual(r.rows.map((t) => [t.occurredAt, t.type, t.amount, t.fees]), [['2026-11-03T14:05:00', 'buy', -36200, 100]]);
});

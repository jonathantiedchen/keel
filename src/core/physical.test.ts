import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { addPhysical, deletePhysical, fineMg, listPhysical, parseWeightMg, setMetalPrice, TROY_OUNCE_MG, valueOf } from './physical.ts';
import { perKgFromSpot } from '../connectors/metalprices.ts';
import { handleApi } from '../server/api.ts';

test('weights accept fractions and decimal separators without sending null to the API', () => {
  for (const weight of ['1/2', '1 / 2', '½', '0.5', '0,5', '.5']) {
    assert.equal(parseWeightMg(weight, 'oz'), 15_552);
  }
  assert.equal(parseWeightMg('1/4', 'oz'), 7_776);
  assert.equal(parseWeightMg('1/10', 'oz'), 3_110);
  assert.equal(parseWeightMg('16,965', 'g'), 16_965);
  for (const weight of ['', '0', '-1', '1/0', '1//2', '1/2 oz', 'NaN', 'Infinity', '0x10', '0.00001', '1000001']) {
    assert.throws(() => parseWeightMg(weight, 'g'), /weight/i);
  }
});

test('fractional ounce input survives the physical API and database round trip', async () => {
  const db = openDb({ path: ':memory:' });
  try {
    const url = new URL('http://localhost/api/physical');
    const body = { name: 'Fractional coin', metal: 'gold', pieces: 1, weightMg: parseWeightMg('1/2', 'oz'), purity: 9999, cost: 0, currency: 'EUR' };
    await handleApi(db, 'POST', url, async () => JSON.stringify(body));
    const result = await handleApi(db, 'GET', url, async () => '') as { assets: { weightMg: number; pieces: number }[] };
    assert.equal(result.assets.length, 1);
    assert.equal(result.assets[0]!.weightMg, 15_552);
    assert.equal(result.assets[0]!.pieces, 1);
  } finally { db.close(); }
});

test('fine metal and value are exact integers', () => {
  assert.equal(fineMg(1, 100_000, 9999), 99_990); // 100 g bar at 999.9
  assert.equal(fineMg(2, 33_930, 9167), 62_207); // two 1 oz Krugerrands, 33.93 g at 916.7, rounded down
  assert.equal(valueOf(1_000_000, 11_305_990), 11_305_990); // 1 kg at €113,059.90/kg
  assert.equal(valueOf(99_990, 11_305_990), 1_130_486); // 99.99 g → €11,304.86
});

test('spot price conversion: gold per gram in EUR, silver from USD per ounce', () => {
  const spot = { xau: { price: 113.0599, currency: 'EUR', unit: 'gram' }, silver_usd_oz: 47.78, fx_rate: 0.908584 };
  assert.equal(perKgFromSpot(spot, 'gold', 'EUR'), 11_305_990);
  assert.equal(perKgFromSpot(spot, 'silver', 'EUR'), Math.round(((47.78 * 0.908584) / TROY_OUNCE_MG) * 1e6 * 100));
  assert.equal(perKgFromSpot(spot, 'gold', 'USD'), null); // asked for EUR, never mix currencies
});

test('listing values each holding with the price for its metal and currency', () => {
  const db = openDb({ path: ':memory:' });
  const bar = addPhysical(db, { name: '100 g bar', metal: 'gold', pieces: 1, weightMg: 100_000, purity: 9999, boughtOn: '2024-03-01', cost: 620_000, currency: 'EUR' });
  addPhysical(db, { name: 'Philharmoniker', metal: 'silver', pieces: 10, weightMg: Math.round(TROY_OUNCE_MG), purity: 9990, cost: 30_000, currency: 'EUR' });
  assert.deepEqual(listPhysical(db).map((a) => a.value), [null, null]); // no price yet: unknown, not zero
  setMetalPrice(db, 'gold', 'EUR', 11_305_990, '2026-11-17T14:52:44Z', 'test');
  const gold = listPhysical(db).find((a) => a.id === bar)!;
  assert.deepEqual([gold.fineMg, gold.value, gold.priceAsOf], [99_990, 1_130_486, '2026-11-17T14:52:44Z']);
  deletePhysical(db, bar);
  assert.equal(listPhysical(db).length, 1);
  assert.throws(() => addPhysical(db, { name: 'x', metal: 'gold', pieces: 1, weightMg: 1, purity: 20_000, cost: 0, currency: 'EUR' }), /CHECK/);
});

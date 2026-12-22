import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../core/db.ts';
import { addManual, listManual, listValuations, setEstimate, updateManual } from '../core/manual.ts';
import { computeEstimates, refreshEstimates } from './estimates.ts';

const series = { '2025K1': 100, '2025K2': 102, '2025K3': 105, '2025K4': 104, '2026K1': 110 };

test('property follows the index from your value, one estimate per quarter end, rounded to 100', () => {
  const rows = computeEstimates({ asOf: '2025-02-10', value: 3_000_000_00 }, { method: 'dk_property', region: '000', category: '2103' }, 'DKK', '2026-12-14', series);
  assert.deepEqual(rows.map((r) => [r.asOf, r.value / 100]), [['2025-03-31', 3_000_000], ['2025-06-30', 3_060_000], ['2025-09-30', 3_150_000], ['2025-12-31', 3_120_000], ['2026-03-31', 3_300_000]]);
  assert.deepEqual(computeEstimates({ asOf: '2026-11-01', value: 1 }, { method: 'dk_property', region: '000', category: '2103' }, 'DKK', '2026-12-14', series), [], 'no index yet for the quarter of your value');
});

test('a vehicle loses a share each year', () => {
  const rows = computeEstimates({ asOf: '2025-12-31', value: 200_000_00 }, { method: 'depreciation', rate: 0.15 }, 'DKK', '2026-12-31');
  assert.equal(rows.length, 4);
  assert.equal(rows.at(-1)!.value, 170_000_00);
});

test('estimates fill in after your newest value, a new value of yours restarts them, switching off removes them', async () => {
  const db = openDb({ path: ':memory:' });
  db.prepare(`INSERT INTO settings (key, value) VALUES ('dk_hpi:000:2103', ?)`).run(JSON.stringify({ at: new Date().toISOString(), series }));
  const id = addManual(db, { name: 'Flat', kind: 'property', value: 3_000_000_00, currency: 'DKK', asOf: '2025-02-10', estimate: { method: 'dk_property', region: '000', category: '2103' } });
  assert.deepEqual(await refreshEstimates(db, undefined, '2026-12-14'), { updated: 1, failed: [] });
  let m = listManual(db)[0]!;
  assert.deepEqual([m.value / 100, m.asOf, m.estimated], [3_300_000, '2026-03-31', true]);

  updateManual(db, id, 3_200_000_00, '2025-08-01'); // your own value mid-way: estimates after it are recomputed from it
  await refreshEstimates(db, id, '2026-12-14');
  assert.deepEqual(listValuations(db, id).map((v) => [v.asOf, v.value / 100, v.source]), [
    ['2025-02-10', 3_000_000, 'you'], ['2025-03-31', 3_000_000, 'estimate'], ['2025-06-30', 3_060_000, 'estimate'], ['2025-08-01', 3_200_000, 'you'],
    ['2025-09-30', 3_200_000, 'estimate'], ['2025-12-31', 3_169_500, 'estimate'], ['2026-03-31', 3_352_400, 'estimate']]);

  setEstimate(db, id, null);
  m = listManual(db)[0]!;
  assert.deepEqual([m.value / 100, m.asOf, m.estimated, listValuations(db, id).length], [3_200_000, '2025-08-01', false, 2]);
});

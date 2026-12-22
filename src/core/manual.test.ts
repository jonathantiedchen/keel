import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { addManual, deleteManual, deleteValuation, listManual, listValuations, updateManual } from './manual.ts';

test('every valuation is kept; the item shows the newest and the change since the first', () => {
  const db = openDb({ path: ':memory:' });
  const id = addManual(db, { name: 'Speedmaster', kind: 'valuables', value: 40_000_00, currency: 'DKK', asOf: '2024-03-01' });
  updateManual(db, id, 45_000_00, '2026-12-01');
  updateManual(db, id, 42_000_00, '2025-06-01'); // backdated: history grows, today's value stays
  updateManual(db, id, 46_000_00, '2026-12-01'); // same day: replaces
  assert.deepEqual(listValuations(db, id).map((v) => [v.asOf, v.value]), [['2024-03-01', 40_000_00], ['2025-06-01', 42_000_00], ['2026-12-01', 46_000_00]]);
  const [m] = listManual(db);
  assert.deepEqual([m!.value, m!.asOf, m!.first, m!.firstAsOf, m!.valuations], [46_000_00, '2026-12-01', 40_000_00, '2024-03-01', 3]);

  deleteValuation(db, id, '2026-12-01'); // a typo: the item falls back to the newest remaining
  assert.deepEqual([listManual(db)[0]!.value, listManual(db)[0]!.asOf], [42_000_00, '2025-06-01']);
  deleteValuation(db, id, '2024-03-01');
  assert.throws(() => deleteValuation(db, id, '2025-06-01'), /only own value/);
  assert.throws(() => updateManual(db, 999, 1, '2026-12-01'), /No item/);

  deleteManual(db, id);
  assert.equal(listValuations(db, id).length, 0, 'history goes with the item');
});

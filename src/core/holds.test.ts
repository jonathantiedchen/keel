import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { hiddenClasses, setHiddenClasses } from './holds.ts';
import { addManual, listManual } from './manual.ts';

test('asset classes: only securities shown by default, the choice is saved, unknown names are dropped', () => {
  const db = openDb({ path: ':memory:' });
  assert.deepEqual(hiddenClasses(db), ['metals', 'property', 'vehicle', 'pension', 'valuables', 'other_asset']);
  setHiddenClasses(db, ['metals', 'valuables', 'metals']);
  assert.deepEqual(hiddenClasses(db), ['metals', 'valuables']);
  db.prepare(`UPDATE settings SET value = '["metals","spaceships"]' WHERE key = 'hidden_asset_classes'`).run();
  assert.deepEqual(hiddenClasses(db), ['metals']);
});

test('the asset kinds can be stored, unknown ones are refused', () => {
  const db = openDb({ path: ':memory:' });
  for (const kind of ['property', 'vehicle', 'pension', 'valuables', 'other_asset'] as const) addManual(db, { name: kind, kind, value: 100, currency: 'EUR', asOf: '2026-12-01' });
  assert.equal(listManual(db).length, 5);
  assert.throws(() => db.prepare(`INSERT INTO manual_items (name, kind, value_minor, currency, as_of) VALUES ('x', 'spaceship', 1, 'EUR', '2026-12-01')`).run());
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { rememberedMapping, rememberMapping } from './importmap.ts';

test('a confirmed column choice comes back for the next file with the same header, wherever the header sits', () => {
  const db = openDb({ path: ':memory:' });
  const first = 'When,Text,Sum\n2026-11-05,Coffee,-3.50\n';
  assert.equal(rememberedMapping(db, first, 'bank'), null);
  rememberMapping(db, first, 'bank', { header: 0, columns: { date: 0, description: 1, amount: 2 } });
  const next = 'Account 123\n\nWhen,Text,Sum\n2026-12-01,Tea,-2.00\n'; // a preamble moves the header down
  assert.deepEqual(rememberedMapping(db, next, 'bank'), { header: 1, columns: { date: 0, description: 1, amount: 2 } }); // header counts non-blank rows, as in CsvMapping
  assert.equal(rememberedMapping(db, next, 'trades'), null, 'kept apart per kind');
  assert.equal(rememberedMapping(db, 'Date,Amount\n2026-12-01,-2\n', 'bank'), null);
});

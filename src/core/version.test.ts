import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import pkg from '../../package.json' with { type: 'json' };

test('the changelog starts with the version in package.json', () => {
  const newest = /^## (\S+) \(\d{4}-\d{2}-\d{2}\)$/m.exec(readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8'));
  assert.equal(newest?.[1], pkg.version);
});

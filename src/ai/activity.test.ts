import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../core/db.ts';
import { aiActivity, clearAiActivity, logAiCall } from './activity.ts';

test('the AI log sums requests per feature, keeps lookups apart, and lists the newest first', () => {
  const db = openDb({ path: ':memory:' });
  logAiCall(db, { feature: 'Chat', provider: 'openrouter', model: 'm', ms: 1200, inputTokens: 1000, outputTokens: 50 });
  logAiCall(db, { feature: 'Chat lookup', provider: '', model: '', ms: 3, detail: 'bookings · Netto' });
  logAiCall(db, { feature: 'Chat', provider: 'openrouter', model: 'm', ms: 800, ok: false, error: 'HTTP 429' });
  logAiCall(db, { feature: 'Insights', provider: 'openrouter', model: 'm', ms: 5000, inputTokens: 3000, outputTokens: 400 });
  const a = aiActivity(db);
  assert.deepEqual(a.total, { calls: 3, failed: 1, inputTokens: 4000, outputTokens: 450, avgMs: 2333 }, 'lookups are not provider requests');
  assert.deepEqual(a.byFeature.map((f) => [f.feature, f.calls, f.failed]), [['Chat', 2, 1], ['Chat lookup', 1, 0], ['Insights', 1, 0]]);
  assert.deepEqual(a.recent.map((r) => [r.feature, r.ok]), [['Insights', true], ['Chat', false], ['Chat lookup', true], ['Chat', true]]);
  assert.equal(a.recent[1]!.error, 'HTTP 429');
  clearAiActivity(db);
  assert.equal(aiActivity(db).recent.length, 0);
});

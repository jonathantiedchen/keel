import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listSuggestions } from '../ai/categorise.ts';
import { ledgerAudit } from './audit.ts';
import { reviewBudget } from './budget.ts';
import { openDb } from './db.ts';
import { demoRefusal, seedDemo } from './demo.ts';
import { listGoals } from './goals.ts';
import { positions } from './holdings.ts';
import { netWorth, netWorthHistory } from './networth.ts';
import { reviewReconciliation } from './reconciliation.ts';
import { recurring } from './recurring.ts';
import { cashFlow } from './summary.ts';

const today = new Date().toISOString().slice(0, 10);

test('sample data fills every page and adds up', () => {
  const db = openDb({ path: ':memory:' });
  seedDemo(db);
  const from = `${Number(today.slice(0, 4)) - 1}${today.slice(4, 7)}`;
  const flow = cashFlow(db, from, today.slice(0, 7), 'EUR');
  assert.equal(flow.length, 13);
  assert.ok(flow.every((m) => m.income <= 365_000), 'transfers between own accounts are not income');
  for (const m of flow.slice(0, -1)) assert.ok(m.income > m.spending && m.spending > 0, m.month);
  assert.equal((db.prepare('SELECT max(booked_on) AS d FROM transactions').get() as { d: string }).d <= today, true);

  const w = netWorth(db), history = netWorthHistory(db);
  assert.ok(w.cash.total > 0 && w.investments.total > 0 && w.metals.total > 0 && w.other.total > 0 && w.debts.total > 0);
  assert.equal(history.at(-1)!.total, w.total);
  // The invented past runs into today's figure without a jump.
  assert.ok(Math.abs(history.at(-2)!.investments - w.investments.total) < w.investments.total * 0.05);
  assert.ok(positions(db).every((p) => p.value !== null && !p.needsCheck));
  assert.ok(listSuggestions(db).length > 0 && listGoals(db).length === 2 && recurring(db).length >= 6);
  assert.ok(ledgerAudit(db));

  const last = flow.at(-2)!.month, budget = reviewBudget(db, last);
  assert.ok(budget.saved && budget.ambiguous === 0);
  assert.ok(budget.items.every((i) => i.actual > 0), 'every budget line has bookings');
  assert.throws(() => seedDemo(db), /empty/);
});

test('works on any day of the year, with only the newest transfers left to confirm', () => {
  for (const day of ['2025-01-01', '2024-02-29', '2025-03-31', '2025-07-15', '2025-12-31']) {
    const db = openDb({ path: ':memory:' });
    seedDemo(db, day);
    const { candidates } = reviewReconciliation(db);
    assert.deepEqual([candidates.length, candidates.every((c) => c.kind === 'transfer' && !c.ambiguous)], [2, true], day);
    db.close();
  }
});

test('the demo refuses to sync, connect or restore, and allows the rest', () => {
  for (const p of ['/api/sync/all', '/api/sync/auto/settings', '/api/connections/1', '/api/parqet/connect', '/api/linked', '/api/enablebanking/setup', '/api/metal-prices/refresh', '/api/backups/restore', '/api/backups/auto'])
    assert.match(demoRefusal('POST', p) ?? '', /demo/, p);
  assert.equal(demoRefusal('GET', '/api/connections'), null);
  for (const p of ['/api/rules', '/api/goals', '/api/backups', '/api/reconciliation']) assert.equal(demoRefusal('POST', p), null, p);
});

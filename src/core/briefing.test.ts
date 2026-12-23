import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { createAccount, importRows } from './ledger.ts';
import { saveBudget } from './budget.ts';
import { briefing, dismissItem } from './briefing.ts';

test('briefing: a shortfall ahead, lines over a saved plan and new prices; a dismissed item returns only when the fact changes', () => {
  const db = openDb({ path: ':memory:' });
  try {
    assert.deepEqual(briefing(db, '2026-12-09'), { items: [], dismissed: [] });
    const id = createAccount(db, { name: 'Bank', currency: 'EUR', kind: 'bank' });
    const row = (date: string, amount: number, counterparty: string) => ({ date, amount, currency: 'EUR', counterparty, description: '' });
    const months = ['07', '08', '09', '10', '11', '12'];
    importRows(db, id, [
      ...months.map((m) => row(`2026-${m}-01`, -900_00, 'Landlord')),
      ...months.map((m) => row(`2026-${m}-03`, m < '11' ? -10_00 : -11_50, 'Streamly')),
      row('2026-12-04', -120_00, 'Supermarket'), row('2026-12-05', -500_00, 'Savings plan'),
    ]);
    const balance = (n: number) => db.prepare(`UPDATE accounts SET balance_minor = ?, balance_currency = 'EUR' WHERE id = ?`).run(n, id);
    balance(100_000_00);
    const kinds = () => briefing(db, '2026-12-09').items.map((i) => i.kind);
    assert.deepEqual(kinds(), ['price'], 'enough cash, and the example budget is nobody\'s plan');
    const price = briefing(db, '2026-12-09').items[0]!;
    assert.ok(price.kind === 'price' && price.name === 'Streamly' && price.previous === 10_00 && price.amount === 11_50);

    balance(500_00);
    const line = (name: string, amount: number, pattern: string, transfer = false) => ({ id: name, name, group: 'G', amount, pattern, transfer, note: '', categoryId: null, accountId: null });
    saveBudget(db, '2026-12', { currency: 'EUR', income: 0, items: [line('Food', 100_00, 'supermarket'), line('Rent', 900_00, 'landlord'), line('Saving', 100_00, 'savings plan', true)] });
    const all = briefing(db, '2026-12-09').items;
    assert.deepEqual(all.map((i) => i.kind), ['low', 'over', 'price'], 'rent exactly on plan and extra saving are not reported');
    const over = all[1]!;
    assert.ok(over.kind === 'over' && over.name === 'Food' && over.planned === 100_00 && over.actual === 120_00);

    dismissItem(db, over.id); dismissItem(db, over.id);
    assert.deepEqual(briefing(db, '2026-12-09').dismissed, [over.id]);
    importRows(db, id, [row('2026-12-06', -1_00, 'Supermarket')]);
    assert.equal(briefing(db, '2026-12-09').items[1]!.id, over.id, 'one more small booking: still dismissed');
    importRows(db, id, [row('2026-12-07', -40_00, 'Supermarket')]);
    assert.notEqual(briefing(db, '2026-12-09').items[1]!.id, over.id, 'well past it: back');
  } finally { db.close(); }
});

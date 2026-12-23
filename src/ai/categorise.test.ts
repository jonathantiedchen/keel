import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../core/db.ts';
import { createAccount, importRows, listCategories, listRules, listTransactions } from '../core/ledger.ts';
import { acceptAll, acceptSuggestion, listSuggestions, merchantOf, rejectSuggestion, suggestCategories, suggestFromAssistant, uncategorisedGroups } from './categorise.ts';
import type { AskJson } from './client.ts';

const row = (date: string, amount: number, counterparty: string, description = '') => ({ date, amount, currency: 'DKK', counterparty, description });

function setup() {
  const db = openDb({ path: ':memory:' });
  const bank = createAccount(db, { name: 'Lunar', currency: 'DKK', kind: 'bank' });
  importRows(db, bank, [
    row('2026-11-01', -4210, 'NETTO NORDBY', 'Netto'), row('2026-11-03', -2190, 'netto nordby', 'Netto'),
    row('2026-11-02', -15000, '', 'Rejsekort optankning'),
    row('2026-11-04', 3000000, '', 'LØNOVERFØRSEL'),
    row('2026-11-05', -2500, 'Mobilepay Peter', ''),
  ]);
  const cat = (n: string) => listCategories(db).find((c) => c.name === n)!.id;
  return { db, cat };
}

test('groups by merchant, case-insensitively, largest total first, with samples', () => {
  const { db } = setup();
  const g = uncategorisedGroups(db);
  assert.deepEqual(g.map((x) => [x.label, x.count, x.total, x.field]), [
    ['LØNOVERFØRSEL', 1, 3000000, 'description'], ['Rejsekort optankning', 1, -15000, 'description'],
    ['NETTO NORDBY', 2, -6400, 'counterparty'], ['Mobilepay Peter', 1, -2500, 'counterparty'],
  ]);
});

test('stores valid suggestions only; accepting creates a rule; rejected groups are not asked again', async () => {
  const { db, cat } = setup();
  let prompt = '';
  const ask: AskJson = async (a) => {
    prompt = a.prompt;
    const idx = (label: string) => a.prompt.split('\n').findIndex((l) => l.includes(label)) - a.prompt.split('\n').indexOf('Groups (index, count, total, currency, merchant, sample texts):') - 1;
    return JSON.stringify({ suggestions: [
      { group: idx('NETTO'), categoryId: cat('Groceries'), confidence: 'high', reason: 'Supermarket chain' },
      { group: idx('Rejsekort'), categoryId: cat('Transport'), confidence: 'high', reason: 'Public transport card' },
      { group: idx('Mobilepay'), categoryId: cat('Salary'), confidence: 'low', reason: 'nonsense' }, // money out, income: dropped
      { group: idx('Mobilepay'), categoryId: 0, confidence: 'low', reason: 'A private person' }, // no fit: dropped
      { group: 99, categoryId: cat('Travel'), confidence: 'high', reason: 'hallucinated group' }, // dropped
      { group: idx('NETTO'), categoryId: 987654, confidence: 'high', reason: 'unknown id' }, // dropped
    ] });
  };
  const r = await suggestCategories(db, ask);
  assert.equal(r.suggested, 2);
  assert.ok(!/Lunar|IBAN|2026-11/.test(prompt), 'no account names or dates in the prompt');
  const s = listSuggestions(db) as { id: number; label: string; categoryName: string }[];
  assert.deepEqual(s.map((x) => [x.label, x.categoryName]).sort(), [['NETTO NORDBY', 'Groceries'], ['Rejsekort optankning', 'Transport']]);

  const netto = s.find((x) => x.label === 'NETTO NORDBY')!;
  assert.equal(acceptSuggestion(db, netto.id).changed, 2); // both bookings, whatever their case
  assert.equal(listRules(db).length, 1);
  assert.equal(listTransactions(db, { query: 'netto' }).items.every((t) => t.categoryName === 'Groceries'), true);
  assert.throws(() => acceptSuggestion(db, netto.id), /already handled/);

  rejectSuggestion(db, s.find((x) => x.label !== 'NETTO NORDBY')!.id);
  assert.ok(!uncategorisedGroups(db).some((g) => g.label === 'Rejsekort optankning'));
});

test('accept all takes high confidence only by default', async () => {
  const { db, cat } = setup();
  await suggestCategories(db, async (a) => {
    const lines = a.prompt.split('\n');
    const at = lines.indexOf('Groups (index, count, total, currency, merchant, sample texts):');
    const idx = (label: string) => lines.findIndex((l) => l.includes(label)) - at - 1;
    return JSON.stringify({ suggestions: [
      { group: idx('NETTO'), categoryId: cat('Groceries'), confidence: 'high', reason: 'x' },
      { group: idx('Rejsekort'), categoryId: cat('Transport'), confidence: 'medium', reason: 'y' },
    ] });
  });
  const { ids, ...counts } = acceptAll(db, 'high');
  assert.deepEqual([counts, ids.length], [{ accepted: 1, changed: 2 }, 1]);
  assert.equal((listSuggestions(db) as unknown[]).length, 1);
});

test('a malformed answer is reported, not stored', async () => {
  const { db } = setup();
  await assert.rejects(suggestCategories(db, async () => JSON.stringify({ nope: true })), /unexpected format/);
  assert.equal((listSuggestions(db) as unknown[]).length, 0);
});

test('changing reference numbers are cut off, so one merchant is one group', () => {
  assert.equal(merchantOf('STADION 12345678'), 'STADION');
  assert.equal(merchantOf('Museum Indg. - 123456789'), 'Museum Indg');
  assert.equal(merchantOf('OVERFØRT Udb. dep. 123-4-5678-9'), 'OVERFØRT Udb. dep');
  assert.equal(merchantOf('AC123456, GM KIOSK'), 'AC123456, GM KIOSK'); // nothing left before the number: kept whole
  assert.equal(merchantOf('268STORCENTER'), '268STORCENTER');
  const db = openDb({ path: ':memory:' });
  const bank = createAccount(db, { name: 'Lunar', currency: 'DKK', kind: 'bank' });
  importRows(db, bank, [row('2026-11-01', -30000, 'STADION 12345678'), row('2026-11-02', -25000, 'STADION 87654321')]);
  assert.deepEqual(uncategorisedGroups(db).map((g) => [g.label, g.count]), [['STADION', 2]]);
});

test('an outside assistant can only add suggestions for review, checked like a model\'s', () => {
  const { db, cat } = setup();
  const keys = new Map(uncategorisedGroups(db).map((g) => [g.label, g.key])); // before: a merchant waiting for review is no longer listed
  const key = (label: string) => keys.get(label)!;
  const r = suggestFromAssistant(db, [
    { merchant: key('NETTO NORDBY'), categoryId: cat('Groceries'), confidence: 'high', reason: 'Supermarket' },
    { merchant: key('Rejsekort optankning'), categoryId: cat('Salary'), confidence: 'low', reason: 'wrong direction' },
    { merchant: key('Mobilepay Peter'), categoryId: cat('Internal transfer'), confidence: 'low', reason: 'transfer' },
    { merchant: 'counterparty|nobody|DKK', categoryId: cat('Groceries'), confidence: 'high', reason: 'made up' },
  ]);
  assert.deepEqual([r.stored, r.skipped.length, r.waitingForReview], [1, 3, 1]);
  assert.equal(listRules(db).length, 0); // nothing applied
  assert.equal(listTransactions(db, { uncategorised: true }).total, 5);
  // Waiting for review now: the same merchant is not offered or accepted again.
  assert.equal(suggestFromAssistant(db, [{ merchant: key('NETTO NORDBY'), categoryId: cat('Groceries'), confidence: 'high', reason: 'again' }]).stored, 0);
});

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../core/db.ts';
import { createAccount, createRule, importRows, listCategories, listRules, listTransactions, renameCategory, setCategory, updateAccount } from '../core/ledger.ts';
import { acceptAll, acceptSuggestion, autoCategorise, listAutoApplied, listSuggestions, saveCategorisationSettings, rejectSuggestion, suggestionTransactions, undoSuggestions } from './categorise.ts';
import { decisionFor, type Decide } from './decide.ts';
import { saveAiSettings, type AskJson } from './client.ts';

const row = (date: string, amount: number, counterparty: string, description = '') => ({ date, amount, currency: 'DKK', counterparty, description });

function setup() {
  const db = openDb({ path: ':memory:' });
  const bank = createAccount(db, { name: 'Lunar', currency: 'DKK', kind: 'bank' });
  importRows(db, bank, [
    row('2026-11-01', -4210, 'NETTO', 'Netto'),
    row('2026-11-02', -15000, 'CINEMAXX', 'Cinemaxx'),
    row('2026-11-03', -9900, 'SPOTIFY', 'Spotify'),
    row('2026-11-04', -2500, 'Peter Hansen', 'MobilePay'),
    row('2026-11-05', -3000, 'FOOBAR APS', ''),
    row('2026-11-06', -1200, 'BAGERIET', 'Bageriet'),
    row('2026-10-06', -1500, 'BAGERIET', 'Bageriet'),
  ]);
  const cat = (n: string) => listCategories(db).find((c) => c.name === n)!.id;
  saveCategorisationSettings(db, { engine: 'jev', threshold: 0.9 });
  return { db, cat };
}

// A fake decision model: confident about Netto and Cinemaxx, unsure about Spotify, declines Peter, no idea about Foobar.
const decide: Decide = async ({ input, choices }) => {
  assert.ok(choices.some((c) => c.value === 'Leisure'));
  assert.ok(!choices.some((c) => c.value === 'Salary'), 'money out is never offered an income category');
  if (input.includes('NETTO')) return { choice: 'Groceries', confidence: 0.97 };
  if (input.includes('CINEMAXX')) return { choice: 'Leisure', confidence: 0.93 };
  if (input.includes('SPOTIFY')) return { choice: 'Subscriptions', confidence: 0.7 };
  if (input.includes('FOOBAR')) return { choice: 'Shopping', confidence: 0.3 };
  return { choice: 'none_of_these', confidence: 0.8 };
};

test('pipeline: history first, confident answers applied, medium for review, unclear to chat, the rest marked', async () => {
  const { db, cat } = setup();
  const bageriet = listTransactions(db).items.find((t) => t.counterparty === 'BAGERIET' && t.bookedOn === '2026-10-06')!;
  setCategory(db, bageriet.id, cat('Groceries'));
  const asked: string[] = [];
  const ask: AskJson = async ({ prompt }) => {
    asked.push(prompt);
    const lines = prompt.split('\n').filter((l) => /^\d+\t/.test(l) && l.split('\t').length > 4);
    const at = (n: string) => lines.findIndex((l) => l.includes(n));
    return JSON.stringify({ suggestions: [
      { group: at('FOOBAR'), categoryId: cat('Shopping'), confidence: 'medium', reason: 'a company' },
      { group: at('SPOTIFY'), categoryId: cat('Subscriptions'), confidence: 'high', reason: 'music streaming' }, // agrees with the decision model
    ] });
  };

  const r = await autoCategorise(db, { decide, ask });
  assert.deepEqual({ history: r.history, auto: r.auto, review: r.review, none: r.none }, { history: 1, auto: 3, review: 1, none: 1 });
  assert.equal(asked.length, 1, 'only what the decision model was unsure about goes to the chat model, in one request');
  assert.ok(!asked[0]!.includes('NETTO') && asked[0]!.includes('FOOBAR'));

  const byName = (n: string) => listTransactions(db).items.find((t) => t.counterparty === n)!;
  assert.equal(byName('NETTO').categoryName, 'Groceries');
  assert.equal(byName('NETTO').autoCategorised, 1);
  assert.equal(byName('CINEMAXX').categoryName, 'Leisure');
  assert.equal(listTransactions(db).items.filter((t) => t.counterparty === 'BAGERIET' && t.categoryName === 'Groceries').length, 2);
  assert.equal(byName('SPOTIFY').categoryName, 'Subscriptions'); // 70% sure, and the chat model agreed
  assert.deepEqual(listSuggestions(db).map((s: any) => s.label), ['FOOBAR APS']);

  // Listed by latest booking, newest first.
  const dates = () => (listAutoApplied(db) as { last: string | null }[]).map((a) => a.last);
  assert.deepEqual(dates().filter((d) => d! < '2026-11-04'), ['2026-11-03', '2026-11-02', '2026-11-01']);
  assert.deepEqual(dates(), dates().toSorted().reverse());

  // Undo puts it back for review and removes the category.
  const netto = (listAutoApplied(db) as { id: number; label: string }[]).find((a) => a.label === 'NETTO')!;
  undoSuggestions(db, [netto.id]);
  assert.equal(byName('NETTO').categoryId, null);
  assert.ok(listSuggestions(db).some((s: any) => s.label === 'NETTO'));

  // A second run asks nothing again: everything is applied, queued or marked.
  const again = await autoCategorise(db, { decide: async () => assert.fail('asked again'), ask: async () => assert.fail('asked again') });
  assert.deepEqual({ auto: again.auto, review: again.review, none: again.none }, { auto: 0, review: 0, none: 0 });
});

test('without a chat model, low-confidence answers still wait for review', async () => {
  const { db } = setup();
  const r = await autoCategorise(db, { decide });
  assert.equal(r.review, 2); // Spotify (medium) and Foobar (low)
  assert.equal(r.none, 2); // Peter and Bageriet (no history in this test)
});

test('Jev and OpenAI Decisions request shapes', async (t) => {
  const db = openDb({ path: ':memory:' });
  saveAiSettings(db, { provider: 'openrouter', apiKey: 'sk-or-0123456789abcdefghij' });
  saveAiSettings(db, { provider: 'openai', apiKey: 'sk-oa-0123456789abcdefghij' });
  const calls: [string, any][] = [];
  const answers = [
    { answers: { category: { type: 'choice', choice: 'Leisure', confidence: 0.91 } } },
    { answers: [{ type: 'choice', name: 'category', choice: 'Leisure', confidence: 0.88 }] },
    { answers: [{ type: 'refusal' }] },
  ];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => { calls.push([url, JSON.parse(String(init.body))]); return new Response(JSON.stringify(answers.shift())); });
  const q = { input: 'Merchant: CINEMAXX', instructions: 'Which?', choices: [{ value: 'Leisure', description: 'Fun' }, { value: 'Housing', description: 'Rent' }] };

  assert.deepEqual(await decisionFor(db, 'jev')(q), { choice: 'Leisure', confidence: 0.91 });
  assert.equal(calls[0]![0], 'https://openrouter.ai/api/alpha/decisions');
  assert.deepEqual(calls[0]![1].questions.category.criteria, { Leisure: 'Fun', Housing: 'Rent' });
  assert.equal(calls[0]![1].model, 'typesafe/jev-1.13');

  assert.deepEqual(await decisionFor(db, 'openai')(q), { choice: 'Leisure', confidence: 0.88 });
  assert.equal(calls[1]![0], 'https://api.openai.com/v1/decisions');
  assert.deepEqual(calls[1]![1].questions[0].choices, q.choices);
  assert.deepEqual(await decisionFor(db, 'openai')(q), { choice: null, confidence: 0 });
  mock.restoreAll();
});

test('a suggestion lists exactly the bookings accepting it would categorise, newest first', async () => {
  const { db, cat } = setup();
  const older = listTransactions(db).items.find((t) => t.counterparty === 'BAGERIET' && t.bookedOn === '2026-10-06')!;
  setCategory(db, older.id, cat('Groceries')); // chosen by hand: a rule would not change it
  await autoCategorise(db, { decide: async ({ input }) => input.includes('SPOTIFY') ? { choice: 'Subscriptions', confidence: 0.7 } : { choice: null, confidence: 0 } });
  const spotify = (listSuggestions(db) as { id: number; label: string }[]).find((s) => s.label === 'SPOTIFY')!;
  const txs = suggestionTransactions(db, spotify.id) as { counterparty: string; accountName: string; amount: number }[];
  assert.deepEqual(txs.map((t) => [t.counterparty, t.accountName, t.amount]), [['SPOTIFY', 'Lunar', -9900]]);
});

test('accepting uses the category you changed it to, one by one and in bulk', async () => {
  const { db, cat } = setup();
  saveCategorisationSettings(db, { threshold: 0.99 }); // nothing applied on its own: everything waits for review
  await autoCategorise(db, { decide: async ({ input }) =>
    input.includes('CINEMAXX') ? { choice: 'Shopping', confidence: 0.9 } : input.includes('SPOTIFY') ? { choice: 'Leisure', confidence: 0.95 } : input.includes('NETTO') ? { choice: 'Groceries', confidence: 0.95 } : { choice: null, confidence: 0 } });
  const id = (label: string) => (listSuggestions(db) as { id: number; label: string }[]).find((s) => s.label === label)!.id;
  const categoryOf = (cp: string) => listTransactions(db).items.find((t) => t.counterparty === cp)!.categoryName;

  acceptSuggestion(db, id('CINEMAXX'), cat('Leisure')); // suggested Shopping, changed to Leisure
  assert.equal(categoryOf('CINEMAXX'), 'Leisure');

  acceptAll(db, 'high', { [id('SPOTIFY')]: cat('Subscriptions') }); // changed in the list, then "Accept all high"
  assert.equal(categoryOf('SPOTIFY'), 'Subscriptions');
  assert.equal(categoryOf('NETTO'), 'Groceries'); // unchanged ones keep the suggestion
  assert.ok(listCategories(db).some((c) => c.name === 'Insurance'));
});

test('payments to your own name become internal transfers, the bank name alone does not', async () => {
  const db = openDb({ path: ':memory:' });
  const bank = createAccount(db, { name: 'Lunar Anna Berg', currency: 'DKK', kind: 'bank' });
  importRows(db, bank, [row('2026-11-01', -500000, 'Anna Berg', 'Overførsel'), row('2026-11-03', -100000, '', 'Anna Berg'), row('2026-11-02', -2900, 'Lunar', 'Fee')]);
  saveCategorisationSettings(db, { engine: 'jev', threshold: 0.9 });
  const r = await autoCategorise(db, { decide: async () => ({ choice: null, confidence: 0 }) });
  assert.equal(r.history, 2); // by counterparty, and by description when the bank leaves the counterparty empty
  const cat = (cp: string) => listTransactions(db).items.find((t) => t.counterparty === cp)!.categoryName;
  assert.equal(cat('Anna Berg'), 'Internal transfer');
  assert.equal(cat('Lunar'), null);
});

test('a renamed account still identifies you by its old name', async () => {
  const db = openDb({ path: ':memory:' });
  const bank = createAccount(db, { name: 'Lunar Anna Berg', currency: 'DKK', kind: 'bank' });
  updateAccount(db, bank, { name: 'Main account' });
  importRows(db, bank, [row('2026-11-05', -7000, 'Anna Berg', 'Overførsel')]);
  saveCategorisationSettings(db, { engine: 'jev', threshold: 0.9 });
  await autoCategorise(db, { decide: async () => ({ choice: null, confidence: 0 }) });
  assert.equal(listTransactions(db).items[0]!.categoryName, 'Internal transfer');
});

test('card category codes from the bank place merchants before any AI, and reconsider ones it could not place', async () => {
  const db = openDb({ path: ':memory:' });
  const bank = createAccount(db, { name: 'Lunar', currency: 'DKK', kind: 'bank' });
  let k = 0;
  const coded = (date: string, amount: number, counterparty: string, code?: string) => ({
    ...row(date, amount, counterparty), ref: `r${++k}`,
    source: { provider: 'enablebanking', key: `r${k}`, evidence: code ? { merchant_category_code: code } : {} },
  });
  importRows(db, bank, [
    coded('2026-11-01', -4210, 'FOETEX', '5411'), coded('2026-11-08', -3900, 'FOETEX', '5411'),
    coded('2026-11-02', -15000, 'KFC', '5814'),
    coded('2026-11-03', -2000, 'PAYPAL *SHOP', '5411'), coded('2026-11-04', -2000, 'PAYPAL *SHOP', '5732'), // codes disagree
    coded('2026-11-05', -5000, 'WISE', '4829'), // money transfer: not a spending category
    coded('2026-11-06', -1000, 'ODD SHOP'), coded('2026-11-07', -1000, 'ODD SHOP'), coded('2026-11-09', -1000, 'ODD SHOP', '5411'), // mostly uncoded
  ]);
  saveCategorisationSettings(db, { engine: 'jev', threshold: 0.9 });
  const asked: string[] = [];
  const r = await autoCategorise(db, { decide: async ({ input }) => { asked.push(input.split('\n')[0]!); return { choice: 'none_of_these', confidence: 0.9 }; } });
  assert.equal(r.codes, 2);
  const by = Object.fromEntries(listTransactions(db).items.map((t) => [t.counterparty, t.categoryName]));
  assert.equal(by['FOETEX'], 'Groceries');
  assert.equal(by['KFC'], 'Dining out');
  assert.equal(by['PAYPAL *SHOP'], null);
  assert.ok(!asked.some((a) => a.includes('FOETEX') || a.includes('KFC')), 'placed by code: no AI asked');
  assert.match((listAutoApplied(db) as { label: string; reason: string }[]).find((a) => a.label === 'FOETEX')!.reason, /Card category 5411.*supermarket/);

  // A merchant an earlier run could not place gets its category once its bookings carry a code.
  importRows(db, bank, [coded('2026-11-10', -3000, 'WISE', '4829')]);
  db.prepare(`UPDATE transaction_sources SET evidence = '{"merchant_category_code":"5812"}' WHERE transaction_id IN (SELECT id FROM transactions WHERE counterparty = 'WISE')`).run();
  assert.equal((await autoCategorise(db, { decide: async () => ({ choice: 'none_of_these', confidence: 0.9 }) })).codes, 1);
  assert.equal(listTransactions(db).items.find((t) => t.counterparty === 'WISE')!.categoryName, 'Dining out');
});

test('undo takes back accepted and rejected suggestions, with the categories set by hand and rules that were there before', async () => {
  const { db, cat } = setup();
  const tx = (d: string) => listTransactions(db).items.find((t) => t.bookedOn === d)!;
  setCategory(db, tx('2026-10-06').id, cat('Dining out')); // one Bageriet booking by hand
  createRule(db, { field: 'counterparty', pattern: 'NETTO', categoryId: cat('Groceries') });
  const add = db.prepare(`INSERT INTO ai_suggestions (group_key, label, count, total_minor, currency, category_id, field, pattern, confidence, reason, status, model)
    VALUES (?, ?, 1, -1, 'DKK', ?, 'counterparty', ?, 'high', '', 'pending', 'test')`);
  for (const [name, c] of [['BAGERIET', 'Groceries'], ['NETTO', 'Groceries'], ['SPOTIFY', 'Subscriptions'], ['FOOBAR APS', 'Shopping']] as const) add.run(name, name, cat(c), name);
  const id = (label: string) => (listSuggestions(db) as { id: number; label: string }[]).find((s) => s.label === label)!.id;
  const before = () => listTransactions(db).items.map((t) => [t.id, t.categoryId, t.categorySource]);
  const start = before();

  const rejected = id('FOOBAR APS');
  rejectSuggestion(db, rejected);
  const r = acceptAll(db, 'high', { [id('BAGERIET')]: cat('Dining out') }); // the category the hand-set booking already has
  assert.equal(r.accepted, 3);
  assert.equal(tx('2026-10-06').categorySource, 'rule'); // follows the rule for now
  assert.equal(undoSuggestions(db, [...r.ids, rejected]).undone, 4);
  assert.deepEqual(before(), start);
  assert.deepEqual(listRules(db).map((x) => x.pattern), ['NETTO']); // it was there before
  assert.equal((listSuggestions(db) as { label: string; categoryName: string }[]).find((s) => s.label === 'BAGERIET')!.categoryName, 'Groceries'); // as first suggested
  assert.equal(listSuggestions(db).length, 4);
  assert.throws(() => undoSuggestions(db, r.ids), /already undone/);
});

test('renamed categories: own-name payments, card codes and the description a model gets still find them', async () => {
  const db = openDb({ path: ':memory:' });
  const bank = createAccount(db, { name: 'Lunar Anna Berg', currency: 'DKK', kind: 'bank' });
  for (const [from, to] of [['Internal transfer', 'Umbuchung'], ['Groceries', 'Food'], ['Leisure', 'Fun']]) renameCategory(db, listCategories(db).find((c) => c.name === from)!.id, to!);
  importRows(db, bank, [row('2026-11-01', -500000, 'Anna Berg'), row('2026-11-02', -15000, 'CINEMAXX'),
    { ...row('2026-11-03', -4210, 'FOETEX'), ref: 'r1', source: { provider: 'enablebanking', key: 'r1', evidence: { merchant_category_code: '5411' } } }]);
  saveCategorisationSettings(db, { engine: 'jev', threshold: 0.9 });
  let told: string | undefined;
  await autoCategorise(db, { decide: async ({ choices }) => { told = choices.find((c) => c.value === 'Fun')?.description; return { choice: 'Fun', confidence: 0.95 }; } });
  assert.deepEqual(Object.fromEntries(listTransactions(db).items.map((t) => [t.counterparty, t.categoryName])), { 'Anna Berg': 'Umbuchung', CINEMAXX: 'Fun', FOETEX: 'Food' });
  assert.match(told!, /Cinema/);
});

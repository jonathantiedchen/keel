import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../core/db.ts';
import { starterBudget } from '../core/budget.ts';
import { createAccount, importRows, listCategories } from '../core/ledger.ts';
import { suggestBudgetLinks } from './budgetLinks.ts';
import type { AskJson } from './client.ts';

test('budget lines: names link safely, the chat model places the rest, bad answers are dropped', async () => {
  const db = openDb({ path: ':memory:' });
  const bank = createAccount(db, { name: 'Lunar', currency: 'DKK', kind: 'bank' });
  importRows(db, bank, [{ date: '2026-11-03', amount: -29900, currency: 'DKK', counterparty: 'FITNESS WORLD 123456', description: '' }]);
  const cat = (n: string) => listCategories(db).find((c) => c.name === n)!.id;
  const plan = starterBudget();
  const gym = plan.items.find((i) => i.name === 'Gym')!.id;
  let prompt = '';
  const ask: AskJson = async (a) => { prompt = a.prompt; return JSON.stringify({ links: [
    { id: gym, categoryId: cat('Leisure'), pattern: 'fitness world', reason: 'the gym' },
    { id: 'not-a-line', categoryId: cat('Leisure'), pattern: '', reason: 'x' },
    { id: plan.items.find((i) => i.name === 'Internet')!.id, categoryId: 99999, pattern: '', reason: 'unknown category' },
  ] }); };
  const r = await suggestBudgetLinks(db, '2026-11', plan, ask);
  const by = (n: string) => r.links.find((l) => l.id === plan.items.find((i) => i.name === n)!.id);
  assert.equal(by('Groceries')!.categoryId, cat('Groceries'));
  assert.equal(by('Insurance')!.categoryId, cat('Insurance'));
  assert.deepEqual([by('Gym')!.categoryId, by('Gym')!.pattern], [cat('Leisure'), 'fitness world']);
  assert.equal(by('Internet'), undefined);
  assert.equal(r.links.length, 3);
  assert.ok(prompt.includes('fitness world') && !prompt.includes('123456'), 'merchants are sent without reference numbers');
  assert.ok(!prompt.includes('Emergency fund\tSavings'), 'savings lines are not asked about');
});

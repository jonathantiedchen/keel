import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openDb, type Db } from '../../src/core/db.ts';
import { seedDemo } from '../../src/core/demo.ts';
import { handleApi } from '../../src/server/api.ts';
import { analyse, keely, QUESTIONS } from './keely.ts';
import Database from './sqlite.ts';

const real = () => { const db = openDb({ path: ':memory:' }); seedDemo(db); return db; };
/** The real demo's tables, copied statement by statement into the browser's database. */
function browser(from: Db): Db {
  const db = new Database();
  db.exec((from.prepare(`SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND type = 'table'`).all() as { sql: string }[]).map((r) => r.sql).join(';\n'));
  for (const { name } of from.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all() as { name: string }[])
    for (const row of from.prepare(`SELECT * FROM ${name}`).raw().all() as unknown[][]) db.prepare(`INSERT INTO ${name} VALUES (${row.map(() => '?').join()})`).run(...row);
  db.exec((from.prepare(`SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND type <> 'table'`).all() as { sql: string }[]).map((r) => r.sql).join(';\n'));
  db.pragma(`user_version = ${from.pragma('user_version', { simple: true })}`);
  db.pragma('foreign_keys = ON');
  return db as unknown as Db;
}

test('the browser database gives the same answers as the real one', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() }); // answers carry the time
  const a = real(), b = browser(a), month = new Date().toISOString().slice(0, 7);
  const ask = (db: Db, method: string, path: string, body = '') => handleApi(db, method, new URL(path, 'http://x'), async () => body).catch((e: Error) => e.message.replace(/^SQLITE_.*?: .*?: /, '')); // the browser's SQLite puts its codes in front
  const pages = ['accounts', 'today', 'briefing', 'transactions', 'reconciliation', `budget/${month}`, `budget/${month}/review`, 'insights', 'goals', 'summary', 'networth', 'networth/history', 'holdings', 'trades', 'activity', 'physical', 'plan', 'recurring', 'left-to-spend', 'expected', 'rules', 'categories', 'audit', 'manual', 'ai/suggestions', 'updates'];
  const changes: [string, string, string?][] = [
    ['POST', 'rules', JSON.stringify({ field: 'counterparty', pattern: 'Blumen Iris', categoryId: 1 })], ['POST', 'ai/suggestions/accept-all', '{}'],
    ['PUT', 'plan/birth-year', JSON.stringify({ year: 1990 })], ['DELETE', 'accounts/2'], ['DELETE', 'rules/1'], ['POST', 'goals', '{"broken":1}'],
  ];
  for (const [method, path, body] of changes) assert.deepEqual(await ask(b, method, `/api/${path}`, body), await ask(a, method, `/api/${path}`, body), `${method} ${path}`);
  for (const page of pages) assert.deepEqual(await ask(b, 'GET', `/api/${page}`), await ask(a, 'GET', `/api/${page}`), page);
});

test('a failed transaction leaves nothing behind, also inside another one', () => {
  const db = new Database();
  db.exec('CREATE TABLE t (n INTEGER)');
  const add = db.transaction((n: number, fail: boolean) => { const r = db.prepare('INSERT INTO t VALUES (@n)').run({ n }); if (fail) throw new Error('no'); return r; });
  assert.deepEqual(add(1, false), { changes: 1, lastInsertRowid: 1 });
  db.transaction(() => { add(2, false); assert.throws(() => add(3, true), /no/); })();
  assert.throws(() => add(4, true), /no/);
  assert.deepEqual(db.prepare('SELECT n FROM t').raw().all(), [[1], [2]]);
  assert.throws(() => db.prepare('SELECT ?').get(), /Missing value/);
});

test('each part the guide points at is still on its page', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const screens = ['../App.tsx', '../BudgetPlanner.tsx', '../Wealth.tsx'].map(read).join('\n');
  const marks = [...read('./Guide.tsx').matchAll(/mark: '([^']+)'/g)].map((m) => m[1]!);
  assert.equal(marks.length, 6);
  for (const name of marks.flatMap((m) => m.match(/\.[\w-]+/g)!)) assert.match(screens, new RegExp(`className=(?:"|{\x60)[^"\x60]*(?<![\\w-])${name.slice(1)}(?![\\w-])`), name);
});

test('Keely has an answer for each question the chat suggests, and its changes can be applied', async () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8'), db = real();
  const ideas = /const ideas = \[(.*?), \.\.\./.exec(app)![1]!.match(/'[^']+'/g)!.map((q) => q.slice(1, -1));
  assert.deepEqual(ideas, QUESTIONS);
  for (const q of QUESTIONS) {
    const a = keely(db, q, 'en');
    assert.match(a.text, /prepared for the demo/);
    assert.doesNotMatch(a.text, /NaN|undefined/);
    if (a.changes.length) await handleApi(db, 'POST', new URL('http://x/api/chat/apply'), async () => JSON.stringify({ changes: a.changes }));
  }
  assert.deepEqual(keely(db, QUESTIONS[1]!, 'en').changes, [], 'nothing left to sort after a Yes');
  assert.match(keely(db, 'What is my name?').text, /only answer these/);
});

test('the analysis names steps with figures, also when a visitor emptied the demo', async () => {
  const db = real(), { text, stale } = await analyse(db, 'en');
  assert.equal(stale, false);
  assert.deepEqual(text!.top.map((x) => x.area), ['goals', 'spending', 'debts']);
  for (const x of text!.top) assert.match(x.text, /€[\d,]+/);
  db.exec('DELETE FROM goals');
  for (const t of [text, (await analyse(db, 'de-DE')).text]) assert.doesNotMatch(JSON.stringify(t), /NaN|undefined|Infinity/);
  assert.ok(!(await analyse(db, 'en')).text!.top.some((x) => x.area === 'goals'));
});

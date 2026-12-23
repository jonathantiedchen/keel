import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { openDb, type Db } from '../core/db.ts';
import { seedDemo } from '../core/demo.ts';
import { parseAmount } from '../core/money.ts';
import { archiveGoal, listGoals } from '../core/goals.ts';
import { handleApi } from '../server/api.ts';
import { registerPlanning } from './planning.ts';

async function connect(db: Db) {
  const server = new McpServer({ name: 'test', version: '1' }), client = new Client({ name: 'test', version: '1' });
  registerPlanning(server, db);
  db.pragma('query_only = ON'); // as the real server opens it
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, call: async (name: string, args = {}) => JSON.parse(((await client.callTool({ name, arguments: args })).content as { text: string }[])[0]!.text) };
}
const eur = (s: string) => parseAmount(s, '.', 'EUR');

test('budget, goals and regular payments through MCP show the figures of the app, and are read-only', async () => {
  const db = openDb({ path: ':memory:' });
  seedDemo(db);
  const { client, call } = await connect(db);
  const app = (path: string) => handleApi(db, 'GET', new URL(`http://localhost/api/${path}`), async () => '') as Promise<any>;
  for (const t of (await client.listTools()).tools) assert.equal(t.annotations?.readOnlyHint, true, t.name);

  const now = await call('budget'), month = new Date(Date.parse(`${now.month}-01`) - 86_400_000).toISOString().slice(0, 7);
  assert.equal(now.planSaved, true);
  const b = await call('budget', { month }), page = await app(`budget/${month}/review`);
  assert.deepEqual(b.lines.map((l: any) => [l.line, eur(l.planned), eur(l.actual), eur(l.left)]), page.items.map((i: any) => [i.name, i.amount, i.actual, i.amount - i.actual]));
  assert.ok(b.lines.some((l: any) => eur(l.actual) > 0));
  assert.equal(b.lines.find((l: any) => l.line === 'Groceries').category, 'Groceries');
  assert.deepEqual([eur(b.income.planned), eur(b.income.actual), eur(b.inNoLine.total)], [page.plan.income, page.income, page.unmatched]);
  assert.equal(eur(b.allLines.actual), page.items.reduce((n: number, i: any) => n + i.actual, 0));

  const goals = await call('list_goals'), g = await app('goals');
  assert.equal(goals.length, 2);
  assert.deepEqual(goals.map((x: any) => [x.goal, x.account, eur(x.target), eur(x.putAside), eur(x.perMonth), x.reachBy]), g.goals.map((x: any) => [x.name, x.accountName, x.target, x.reserved, g.pace[x.id].perMonth, g.pace[x.id].reachBy]));

  const regular = await call('list_regular_payments'), r = await app('recurring');
  assert.deepEqual(regular.payments.map((p: any) => [p.name, eur(p.amount), eur(p.perMonth), p.next]), r.map((p: any) => [p.name, p.amount, p.monthly, p.next]));
  assert.equal(eur(regular.totalsPerMonth[0].out), r.filter((p: any) => p.monthly < 0).reduce((n: number, p: any) => n + p.monthly, 0));
});

test('MCP: a month without a budget says so instead of showing the example; empty and archived are left out', async () => {
  const db = openDb({ path: ':memory:' });
  const { call } = await connect(db);
  assert.deepEqual(await call('budget', { month: '2026-10' }), { month: '2026-10', planSaved: false, latestSavedMonth: null });
  assert.deepEqual(await call('list_goals'), []);
  assert.deepEqual(await call('list_regular_payments'), { totalsPerMonth: [], payments: [] });

  const demo = openDb({ path: ':memory:' });
  seedDemo(demo, '2026-12-23');
  archiveGoal(demo, listGoals(demo)[0]!.id);
  const second = await connect(demo);
  assert.deepEqual(await second.call('budget', { month: '2027-02' }), { month: '2027-02', planSaved: false, latestSavedMonth: '2026-12' });
  assert.equal((await second.call('list_goals')).length, 1);
});

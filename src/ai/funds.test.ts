import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../core/db.ts';
import { putSetting, saveAiSettings, searchWeb, type Source } from './client.ts';
import { applyChanges, proposals } from './fixes.ts';
import { chat, lookup, tooPersonal } from './insights.ts';

const A = 'IE0000000001', B = 'IE0000000002', C = 'IE0000000003';
const report = (isin: string, name: string, cost: string) => ({ isin, name, fetchedAt: new Date().toISOString(), asOf: '2026-12-21', cost, risk: 4, index: 'World Index', goal: null, distribution: 'Accumulating', size: null, swap: false,
  holdings: [{ name: 'Northwind Inc', weight: 5 }], countries: [], sectors: [], documents: [] });
const setUp = () => {
  const db = openDb({ path: ':memory:' });
  saveAiSettings(db, { provider: 'openai', apiKey: 'sk-test-0123456789abcdefghij', model: 'gpt-x' });
  putSetting(db, 'fundfacts_key', 'sample-key-abcd');
  putSetting(db, 'fundfacts_left', JSON.stringify({ remaining: 2, limit: 5, resetAt: Date.now() / 1000 + 999 }));
  for (const r of [report(A, 'World Shares ETF', '0.20%'), report(B, 'Global Shares ETF', '0.12%')]) putSetting(db, `fund_report:${r.isin}`, JSON.stringify(r));
  return db;
};
const step = (o: object) => JSON.stringify({ action: 'lookup', text: '', tool: '', query: '', from: '', to: '', changes: [], ...o });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('fund reports: compared by the app, and a missing one costs a lookup only after a Yes', () => {
  const db = setUp();
  const r = lookup(db, 'fund_reports', { query: `${A} ${B} ${C}`, from: '', to: '' }) as any;
  assert.deepEqual(r.reports.map((x: any) => x.costPerYear), ['0.12%', '0.20%'], 'by name');
  assert.deepEqual([r.noReportYet, r.overlaps[0].sharedAtLeast, r.lookupsLeftThisMonth], [[C], '5.0 %', 2]);
  assert.equal((lookup(db, 'fund_reports', { query: 'global', from: '', to: '' }) as any).reports[0].isin, B);

  const want = (isin: string) => ({ kind: 'look_up_fund', pattern: isin, name: 'Some ETF' });
  const p = proposals(db, [want(C.toLowerCase()), want(C), want(A), want('nonsense')]);
  assert.deepEqual(p.map((x) => x.summary), [`Look up Some ETF (${C}) at FundFacts: uses 1 of your 2 lookups left this month`], 'not twice, not a saved one, not a wrong ISIN');
  assert.throws(() => applyChanges(db, p), /on its own/);
  putSetting(db, `fund_report:${A}`, JSON.stringify({ ...report(A, 'World Shares ETF', '0.20%'), fetchedAt: '2025-01-02T08:00:00Z' }));
  assert.equal(proposals(db, [want(A)]).length, 1, 'an old report may be renewed');
  putSetting(db, 'fundfacts_left', JSON.stringify({ remaining: 0, limit: 5, resetAt: Date.now() / 1000 + 999 }));
  assert.deepEqual(proposals(db, [want(C)]), [], 'none left');
});

test('web search: only the question goes out, answers carry numbered sources, amounts and a switched-off search are stopped', async (t) => {
  const db = setUp(), sent: { url: string; body: any }[] = [], prompts: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return json({ output: [{ type: 'web_search_call' }, { type: 'message', content: [{ type: 'output_text', text: 'It costs 0.12 % [7] ([fund.example](https://fund.example/a?utm_source=openai)). [x](javascript:alert(1))',
      annotations: [{ type: 'url_citation', url: 'https://fund.example/a?utm_source=openai', title: 'Fund page' }, { type: 'url_citation', url: 'https://index.example/b', title: 'Index' }] }] }] });
  });
  const run = (steps: string[]) => chat(db, [{ role: 'user', text: 'What does it cost?' }], async (a) => { prompts.push(a.prompt); return steps.shift()!; });
  const search = step({ tool: 'web_search', query: 'Global Shares ETF ongoing cost' }), answer = step({ action: 'answer', text: 'It costs 0.12 % [1].' });

  assert.match((await run([answer]), prompts.pop()!), /Web search: on\. FundFacts key: set/, 'on by default');
  saveAiSettings(db, { web: false });
  assert.deepEqual((await run([search, answer])).lookups, [], 'the answer does not claim a search');
  assert.equal(sent.length, 0, 'switched off');
  assert.match(prompts[1]!, /Web search is off/);

  saveAiSettings(db, { web: true });
  const works = globalThis.fetch, live = { steps: [], running: false };
  let during = '';
  globalThis.fetch = (async () => { during = JSON.stringify(live); throw new Error('offline'); }) as typeof fetch;
  const failed = await chat(db, [{ role: 'user', text: 'Cost?' }], async () => [search, answer][during ? 1 : 0]!, undefined, undefined, live).finally(() => { globalThis.fetch = works; });
  assert.deepEqual([JSON.parse(during).running, JSON.parse(during).steps.length, live.running, failed.lookups[0]!.failed], [true, 1, false, true], 'shown while it runs, then marked as failed');
  const r = await run([step({ tool: 'web_search', query: 'is 1.250,00 EUR in Global Shares ETF good' }), search, answer]);
  assert.equal(sent.length, 1, 'the one with an amount is not sent');
  assert.equal(sent[0]!.url, 'https://api.openai.com/v1/responses');
  assert.match(sent[0]!.body.input, /^Today is [\d-]+\. Question: Global Shares ETF ongoing cost$/);
  assert.equal(sent[0]!.body.store, false);
  assert.deepEqual(r.sources, [{ title: 'Fund page', url: 'https://fund.example/a' }, { title: 'Index', url: 'https://index.example/b' }]);
  assert.match(prompts.at(-1)!, /It costs 0\.12 % \[1\]\. \[x\]\(javascript:alert\(1\)\) \[2\]/, "the page's own [7] is gone");
  assert.deepEqual(r.lookups.map((l) => l.query), ['Global Shares ETF ongoing cost']);

  t.mock.method(globalThis, 'fetch', async () => json({ error: { message: 'no search for this model' } }, 400));
  assert.equal((await run([search, answer])).text, 'It costs 0.12 % [1].', 'a failed search does not end the answer');
  assert.match(prompts.at(-1)!, /no search for this model/);
});

test('web search with Anthropic resumes a paused turn and keeps its citations', async (t) => {
  const db = openDb({ path: ':memory:' }), sources: Source[] = [], bodies: any[] = [];
  saveAiSettings(db, { provider: 'anthropic', apiKey: 'sk-ant-aaaaaaaaaaaaaaaaaaaa1111' });
  const message = (stop_reason: string, content: object[]) => json({ id: 'm', type: 'message', role: 'assistant', model: 'x', stop_reason, content, usage: { input_tokens: 10, output_tokens: 5 } });
  const replies = [message('pause_turn', [{ type: 'server_tool_use', id: 's', name: 'web_search', input: {} }]),
    message('end_turn', [{ type: 'text', text: 'Costs 0.12 %', citations: [{ type: 'web_search_result_location', url: 'https://fund.example/a', title: 'Fund page', cited_text: '', encrypted_index: '' }] }, { type: 'text', text: '.' }])];
  t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return replies.shift()!; });
  assert.equal(await searchWeb(db, 'cost?', sources, '2026-12-25'), 'Costs 0.12 % [1].');
  assert.equal(sources[0]!.title, 'Fund page');
  assert.deepEqual([bodies[0].tools[0].type, bodies[1].messages.length], ['web_search_20250305', 2]);
});

test('what may not go into a web search', () => {
  for (const q of ['is 1250 EUR enough', 'DE89 3704 0044 0532 0130 00', '€50 a month', 'put 80 eur into it', '12,500.00']) assert.equal(tooPersonal(q), true, q);
  for (const q of ['iShares Core S&P 500 cost 2026', 'IE00B4L5Y983 factsheet', 'STOXX Europe 600 rules', 'is 0.07 % cheap for an ETF']) assert.equal(tooPersonal(q), false, q);
});

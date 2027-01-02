import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../core/db.ts';
import { AiApiError, aiFor, aiSettings, listModels, removeAiKey, saveAiSettings, searchWeb, type Source } from './client.ts';

const KEY = 'sk-test-0123456789abcdefghij';
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test('each provider keeps its own key and model; Anthropic defaults to Opus', () => {
  const db = openDb({ path: ':memory:' });
  assert.deepEqual([aiSettings(db).provider, aiSettings(db).model, aiSettings(db).configured], ['anthropic', 'claude-opus-5-5', false]);
  saveAiSettings(db, { apiKey: 'sk-ant-aaaaaaaaaaaaaaaaaaaa1111' });
  saveAiSettings(db, { provider: 'openrouter', apiKey: KEY });
  assert.deepEqual([aiSettings(db).model, aiSettings(db).keyHint], [null, '…ghij']);
  assert.throws(() => aiFor(db), /Pick a OpenRouter model/);
  saveAiSettings(db, { model: 'openai/gpt-x' });
  saveAiSettings(db, { provider: 'anthropic' });
  assert.deepEqual([aiSettings(db).keyHint, aiSettings(db).model], ['…1111', 'claude-opus-5-5']);
  removeAiKey(db);
  saveAiSettings(db, { provider: 'openrouter' });
  assert.deepEqual([aiSettings(db).configured, aiSettings(db).model], [true, 'openai/gpt-x']);
});

test('the notice that AI is not investment advice is confirmed once, whatever the provider', () => {
  const db = openDb({ path: ':memory:' });
  saveAiSettings(db, { apiKey: KEY });
  assert.equal(aiSettings(db).accepted, false); // a key from before the notice does not count as a yes
  saveAiSettings(db, { accepted: true });
  saveAiSettings(db, { provider: 'local' });
  removeAiKey(db);
  assert.equal(aiSettings(db).accepted, true);
});

test('OpenAI-compatible providers: request shape, fenced JSON, errors and model list', async (t) => {
  const db = openDb({ path: ':memory:' });
  saveAiSettings(db, { provider: 'gemini', apiKey: KEY, model: 'gemini-x' });
  const calls: [string, RequestInit][] = [];
  const answers = [
    reply({ choices: [{ finish_reason: 'stop', message: { content: '```json\n{"ok":true}\n```' } }] }),
    reply({ error: 'bad key' }, 401),
    reply({ data: [{ id: 'models/gemini-x' }, { id: 'models/text-embedding-4' }, { id: 'models/gemini-a' }] }),
  ];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => { calls.push([url, init]); return answers.shift()!; });

  const ask = aiFor(db);
  assert.equal(await ask({ system: 's', prompt: 'p', schema: { type: 'object' } }), '{"ok":true}');
  const [url, init] = calls[0]!;
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  assert.equal((init.headers as Record<string, string>).Authorization, `Bearer ${KEY}`);
  const body = JSON.parse(String(init.body));
  assert.equal(body.model, 'gemini-x');
  assert.deepEqual(body.messages.map((m: { role: string }) => m.role), ['system', 'user']);
  assert.equal(body.response_format.type, 'json_schema');

  await assert.rejects(ask({ system: 's', prompt: 'p', schema: {} }), (e) => e instanceof AiApiError && e.status === 401);
  assert.deepEqual(await listModels(db), ['gemini-a', 'gemini-x']);
  mock.restoreAll();
});

test('an OpenRouter management key is refused when saved; a regular key passes', async (t) => {
  const { checkKey } = await import('./client.ts');
  const answers = [{ data: { is_management_key: true, is_provisioning_key: true } }, { data: { is_management_key: false, is_provisioning_key: false } }];
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(answers.shift())));
  await assert.rejects(checkKey('openrouter', KEY), /management key/);
  await checkKey('openrouter', KEY);
  await checkKey('anthropic', KEY); // no lookup for other providers
  mock.restoreAll();
});

test('local model: no key, loopback address only, no auth header, clear error when nothing runs', async (t) => {
  const db = openDb({ path: ':memory:' });
  saveAiSettings(db, { provider: 'local' });
  assert.deepEqual([aiSettings(db).configured, aiSettings(db).baseUrl], [true, 'http://127.0.0.1:11434/v1']);
  for (const bad of ['http://192.168.1.5:11434/v1', 'https://api.example.com/v1', 'file:///etc', 'http://user:pw@localhost/v1', 'nope'])
    assert.throws(() => saveAiSettings(db, { baseUrl: bad }), /this computer|address/);
  saveAiSettings(db, { baseUrl: 'http://localhost:1234/v1/', model: 'qwen3:8b' });
  assert.equal(aiSettings(db).baseUrl, 'http://localhost:1234/v1');
  const calls: [string, RequestInit][] = [];
  const answers = [reply({ data: [{ id: 'qwen3:8b' }, { id: 'nomic-embed-text' }] }), reply({ choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }] })];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => { calls.push([url, init]); return answers.shift()!; });
  assert.deepEqual(await listModels(db), ['qwen3:8b']);
  assert.equal(await aiFor(db)({ system: 's', prompt: 'p', schema: {} }), '{"ok":true}');
  assert.deepEqual(calls.map(([u]) => u), ['http://localhost:1234/v1/models', 'http://localhost:1234/v1/chat/completions']);
  assert.ok(calls.every(([, i]) => !('Authorization' in (i.headers as object))));
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(aiFor(db)({ system: 's', prompt: 'p', schema: {} }), /Nothing answers at http:\/\/localhost:1234/);
});

test('Grok and DeepSeek: asked through their Responses API, and Grok names its sources by page', async (t) => {
  const db = openDb({ path: ':memory:' });
  let reply: object = {};
  const sent: { url: string; body: any }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => { sent.push({ url, body: init.body && JSON.parse(String(init.body)) }); return new Response(JSON.stringify(reply)); });
  const text = (value: string, annotations: object[] = []) => ({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: value, annotations }] }], usage: { input_tokens: 3, output_tokens: 2 } });
  for (const [provider, base] of [['grok', 'https://api.grok.com/v1'], ['deepseek', 'https://api.deepseek.com']] as const) {
    saveAiSettings(db, { provider, apiKey: 'k', model: 'm' });
    reply = text('{"ok":true}');
    const ask = () => aiFor(db)({ system: 's', prompt: 'p', schema: { type: 'object' } });
    assert.equal(await ask(), '{"ok":true}');
    const { url, body } = sent.at(-1)!;
    assert.deepEqual([url, body.store, body.stream, body.text.format.type], [`${base}/responses`, false, undefined, 'json_schema']);
    reply = { status: 'incomplete', output: [] };
    await assert.rejects(ask(), /cut off/);
    reply = { data: [{ id: 'm' }, { id: 'grok-imagine-video' }] };
    assert.deepEqual([await listModels(db), sent.at(-1)!.url], [['m'], `${base}/models`]);
    assert.equal(aiSettings(db).canSearch, provider === 'grok');
  }
  saveAiSettings(db, { provider: 'grok' });
  reply = text('It costs 0.2 %[[1]](https://fund.example/a).', [{ type: 'url_citation', url: 'https://fund.example/a', title: '1' }]);
  const sources: Source[] = [];
  assert.equal(await searchWeb(db, 'cost of fund A', sources, '2027-01-02'), 'It costs 0.2 % [1].');
  assert.deepEqual(sources, [{ title: 'fund.example', url: 'https://fund.example/a' }]);
});

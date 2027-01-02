import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { openDb, type Db } from '../core/db.ts';
import { aiFor, aiSettings, listModels, saveAiSettings, searchWeb, type Source } from './client.ts';
import { chatgptToken, completeChatgpt, completeOpenrouter, signOutChatgpt, startChatgpt, startOpenrouter } from './signin.ts';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
const idToken = (claims: object) => {
  const text = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({ iss: 'https://auth.openai.com', aud: 'oaiapp_1', sub: 'user-1', email: 'sam@example.com', exp: Date.now() / 1000 + 600, ...claims })}`;
  return `${text}.${sign('RSA-SHA256', Buffer.from(text), privateKey).toString('base64url')}`;
};
const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
type Answer = (url: string, init: RequestInit) => Response;

/** Answers every request by the end of its address, and keeps what was sent. */
function net(t: { mock: { method: typeof import('node:test').mock.method } }, answers: Record<string, Answer>) {
  const sent: { url: string; init: RequestInit }[] = [];
  const all: Record<string, Answer> = { '/jwks.json': () => json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] }), ...answers };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    sent.push({ url, init });
    const path = Object.keys(all).find((p) => url.endsWith(p));
    assert.ok(path, `unexpected request to ${url}`);
    return all[path]!(url, init);
  });
  return { sent, form: (path: string) => sent.filter((s) => s.url.endsWith(path)).map((s) => Object.fromEntries(s.init.body as URLSearchParams)) };
}
const query = (url: string) => new URL(url).searchParams;
const back = (q: URLSearchParams, more: Record<string, string> = {}) => new URLSearchParams({ state: q.get('state')!, code: 'c1', client_id: 'oaiapp_1', ...more });
const tokens = (nonce: string, more: object = {}) => json({ access_token: 'at1', refresh_token: 'rt1', id_token: idToken({ nonce }), expires_in: 3600, scope: SCOPE, ...more });
const sse = (...events: object[]) => new Response(events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join(''));
const message = (text: string, annotations: object[] = []) => ({ type: 'response.output_item.done', item: { type: 'message', content: [{ type: 'output_text', text, annotations }] } });
const DONE = { type: 'response.completed', response: { output: [], usage: { input_tokens: 5, output_tokens: 2 } } };

async function signedIn(t: Parameters<typeof net>[0], answers: Record<string, Answer> = {}, first: object = {}, refreshed?: () => Response) {
  const db = openDb({ path: ':memory:' });
  let nonce = '';
  const n = net(t, { '/oauth/token': (_url, init) => (init.body as URLSearchParams).get('grant_type') === 'refresh_token' ? refreshed!() : tokens(nonce, first), ...answers });
  const q = query(startChatgpt(db).url);
  nonce = q.get('nonce')!;
  await completeChatgpt(db, back(q));
  return { db, q, ...n };
}
const model = (db: Db) => db.prepare("INSERT INTO settings (key, value) VALUES ('ai_model_chatgpt', 'gpt-x')").run();

test('ChatGPT: the first sign-in registers Keel, checks who signed in and becomes the connection', async (t) => {
  const { db, q, form } = await signedIn(t);
  assert.deepEqual([q.get('client_id'), q.get('agent_name_hint'), q.get('redirect_uri'), q.get('scope')?.split(' ').sort().join(' ')],
    ['dynamic_agent_client', 'Keel', 'http://127.0.0.1:4319/ai/chatgpt/callback', SCOPE.split(' ').sort().join(' ')]);
  assert.match(q.get('ext_agent_host_id')!, /^urn:uuid:[0-9a-f-]{36}$/);
  const sent = form('/oauth/token')[0]!;
  assert.deepEqual([sent.client_id, sent.redirect_uri, sent.resource], ['oaiapp_1', q.get('redirect_uri'), 'https://api.openai.com/v1']);
  assert.equal(createHash('sha256').update(sent.code_verifier!).digest('base64url'), q.get('code_challenge'));
  const s = aiSettings(db);
  assert.deepEqual([s.provider, s.configured, s.chatgpt, s.canSearch], ['chatgpt', true, 'sam@example.com', true]);
  assert.ok(!JSON.stringify(s).includes('at1') && !JSON.stringify(s).includes('rt1')); // no token reaches the page
  await assert.rejects(completeChatgpt(db, back(q)), /already used/);
});

test('ChatGPT: a wrong state, nonce, audience or signature connects nothing', async (t) => {
  const db = openDb({ path: ':memory:' });
  let claims: object = {}, broken = false;
  net(t, { '/oauth/token': () => json({ access_token: 'at1', refresh_token: 'rt1', scope: SCOPE, id_token: broken ? idToken(claims).replace(/.{8}$/, 'AAAAAAAA') : idToken(claims) }) });
  const attempt = async (change: (nonce: string) => object) => {
    const q = query(startChatgpt(db).url);
    claims = change(q.get('nonce')!);
    await assert.rejects(completeChatgpt(db, back(q)), /could not check who signed in/);
  };
  await assert.rejects(completeChatgpt(db, back(query(startChatgpt(db).url), { state: 'other' })), /did not finish/);
  await attempt(() => ({ nonce: 'other' }));
  await attempt((nonce) => ({ nonce, aud: 'someone-else' }));
  await attempt((nonce) => ({ nonce, iss: 'https://evil.example' }));
  await attempt((nonce) => ({ nonce, exp: 1000 }));
  broken = true;
  await attempt((nonce) => ({ nonce }));
  assert.equal(aiSettings(db).configured, false);
});

test('ChatGPT: signed in without allowing the plan connects nothing, and the next try asks again', async (t) => {
  const db = openDb({ path: ':memory:' });
  let nonce = '';
  net(t, { '/oauth/token': () => tokens(nonce, { scope: 'openid email' }) });
  const q = query(startChatgpt(db).url);
  nonce = q.get('nonce')!;
  await assert.rejects(completeChatgpt(db, back(q)), /did not let Keel use your ChatGPT plan/);
  assert.equal(aiSettings(db).ready.chatgpt, false);
  const again = query(startChatgpt(db).url);
  assert.deepEqual([again.get('client_id'), again.get('prompt'), again.get('agent_name_hint')], ['oaiapp_1', 'consent', null]);
});

test('ChatGPT: asks as a stream with the plan, and reads answer, usage, models and errors', async (t) => {
  let answer = (): Response => sse(message('{"ok":true}'), DONE);
  const { db, sent } = await signedIn(t, {
    '/v1/responses': () => answer(),
    '/v1/models': () => json({ models: [{ slug: 'gpt-x', visibility: 'list' }, { slug: 'hidden', visibility: 'hide' }] }),
  });
  assert.deepEqual(await listModels(db), ['gpt-x']);
  model(db);
  const ask = () => aiFor(db)({ system: 's', prompt: 'p', schema: { type: 'object' } });
  assert.equal(await ask(), '{"ok":true}');
  const { url, init } = sent.at(-1)!, body = JSON.parse(String(init.body));
  assert.equal(url, 'https://api.openai.com/v1/responses');
  assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer at1');
  assert.deepEqual([body.store, body.stream, body.instructions, body.input, body.text.format.type], [false, true, 's', [{ role: 'user', content: 'p' }], 'json_schema']);

  answer = () => sse(message('{"ok"'));
  await assert.rejects(ask(), /cut off/);
  answer = () => sse({ type: 'response.failed', response: { error: { message: 'boom' } } });
  await assert.rejects(ask(), /boom/);
  answer = () => json({ error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'x' } }, 429);
  await assert.rejects(ask(), /used up for now/);
  answer = () => json({ error: { code: 'subscription_sharing_user_not_eligible' } }, 403);
  await assert.rejects(ask(), /does not let this account/);
  answer = () => json({ detail: 'region' }, 403);
  await assert.rejects(ask(), /403 \(region\)/);
});

test('ChatGPT: a web search leaves out what a plan does not accept and keeps its sources', async (t) => {
  const { db, sent } = await signedIn(t, { '/v1/responses': () => sse(message('It costs 0.2 % ([issuer](https://fund.example/a))', [{ type: 'url_citation', url: 'https://fund.example/a', title: 'Fund A' }]), DONE) });
  model(db);
  const sources: Source[] = [];
  assert.match(await searchWeb(db, 'cost of fund A', sources, '2027-01-02'), /\[1\]/);
  assert.deepEqual(sources, [{ title: 'Fund A', url: 'https://fund.example/a' }]);
  assert.ok(!('max_tool_calls' in JSON.parse(String(sent.at(-1)!.init.body))));
});

test('ChatGPT: one shared refresh, kept through a network failure, ended when OpenAI says so', async (t) => {
  let refreshed = (): Response => json({ access_token: 'at2', refresh_token: 'rt2', expires_in: 60 });
  const { db, form } = await signedIn(t, {}, { expires_in: 60 }, () => refreshed());
  const before = form('/oauth/token').length;
  assert.deepEqual(await Promise.all([chatgptToken(db), chatgptToken(db)]), ['at2', 'at2']);
  const [f, ...more] = form('/oauth/token').slice(before);
  assert.deepEqual([f!.refresh_token, f!.client_id, more.length], ['rt1', 'oaiapp_1', 0]);
  refreshed = () => { throw new TypeError('offline'); };
  await assert.rejects(chatgptToken(db), /could not be reached/);
  assert.equal(aiSettings(db).configured, true);
  refreshed = () => json({ error: 'invalid_grant' }, 400);
  await assert.rejects(chatgptToken(db), /has ended/);
  assert.equal(aiSettings(db).configured, false);
});

test('ChatGPT: signing out ends it at OpenAI; the next sign-in keeps the app and refuses another person', async (t) => {
  let nonce = '', sub = 'user-1';
  const db = openDb({ path: ':memory:' });
  const { form } = net(t, { '/oauth/token': () => tokens(nonce, { id_token: idToken({ nonce, sub }) }), '/oauth/revoke': () => new Response('') });
  const go = async (other = false, more = {}) => { const q = query(startChatgpt(db, other).url); nonce = q.get('nonce')!; await completeChatgpt(db, back(q, more)); return q; };
  await go();
  assert.deepEqual(await signOutChatgpt(db), { ended: true });
  assert.equal(form('/oauth/revoke')[0]!.token, 'rt1');
  assert.equal(aiSettings(db).configured, false);
  await assert.rejects(chatgptToken(db), /Sign in/);
  sub = 'user-2';
  await assert.rejects(go(), /different ChatGPT account/);
  assert.equal(aiSettings(db).configured, false);
  assert.equal((await go(true)).get('client_id'), 'dynamic_agent_client');
  await assert.rejects(go(false, { client_id: 'oaiapp_2' }), /did not finish registering/);
});

test('OpenRouter: a key made for Keel with a limit filled in becomes the connection, with a model', async (t) => {
  const db = openDb({ path: ':memory:' });
  const { sent } = net(t, { '/auth/keys': () => json({ key: 'sk-or-v1-abcdefghijklmnop' }) });
  const q = query(startOpenrouter(db).url);
  assert.deepEqual([q.get('callback_url'), q.get('limit'), q.get('code_challenge_method')], ['http://localhost:4319/ai/openrouter/callback', '5', 'S256']);
  await assert.rejects(completeChatgpt(db, back(q)), /did not finish/); // another sign-in's answer
  await completeOpenrouter(db, back(q));
  const body = JSON.parse(String(sent[0]!.init.body));
  assert.equal(createHash('sha256').update(body.code_verifier).digest('base64url'), q.get('code_challenge'));
  const s = aiSettings(db);
  assert.deepEqual([s.provider, s.configured, s.keyHint, s.model], ['openrouter', true, '…mnop', 'anthropic/claude-haiku-5.5']);
});

test('ChatGPT: a refused code says why, and the next try goes on with the same registration', async (t) => {
  const db = openDb({ path: ':memory:' });
  let nonce = '', refuse: string | null = 'invalid_grant';
  net(t, { '/oauth/token': () => refuse ? json({ error: refuse }, 400) : tokens(nonce) });
  await assert.rejects(completeChatgpt(db, back(query(startChatgpt(db).url))), /refused the sign-in: invalid_grant.*try again/);
  assert.equal(aiSettings(db).configured, false);
  const q = query(startChatgpt(db).url);
  assert.equal(q.get('client_id'), 'oaiapp_1');
  refuse = 'invalid_client'; // this registration does not work: start over
  await assert.rejects(completeChatgpt(db, back(q)), /invalid_client/);
  const again = query(startChatgpt(db).url);
  assert.equal(again.get('client_id'), 'dynamic_agent_client');
  refuse = null; nonce = again.get('nonce')!;
  await completeChatgpt(db, back(again));
  assert.equal(aiSettings(db).configured, true);
});

test('OpenRouter only for sorting leaves the AI in use as it is', async (t) => {
  const { db } = await signedIn(t, { '/auth/keys': () => json({ key: 'sk-or-v1-abcdefghijklmnop' }) });
  await completeOpenrouter(db, back(query(startOpenrouter(db, true).url)));
  assert.deepEqual([aiSettings(db).provider, aiSettings(db).ready.openrouter], ['chatgpt', true]);
  saveAiSettings(db, { provider: 'openai', apiKey: 'sk-openai', sorting: true });
  assert.deepEqual([aiSettings(db).provider, aiSettings(db).ready.openai], ['chatgpt', true]);
  const empty = openDb({ path: ':memory:' });
  saveAiSettings(empty, { provider: 'openai', apiKey: 'sk-openai', sorting: true });
  assert.equal(aiSettings(empty).provider, 'openai'); // nothing was connected, so it serves both
});

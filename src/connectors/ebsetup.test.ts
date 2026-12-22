import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { createPublicKey, createVerify } from 'node:crypto';
import { openDb } from '../core/db.ts';
import { configStatus } from './enablebanking.ts';
import { cancelSetup, checkSetup, finishSetupFromLink, finishSetupFromPaste, setupStatus, startSetup } from './ebsetup.ts';

const APP_ID = '0b1e5a2c-1111-4222-8333-944455556666';
let server: Server, seen: { path: string; auth?: string; body: any }[] = [], active = false, refuse = 0, profileMisses = 0;

before(async () => {
  server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const path = req.url!, auth = req.headers.authorization, body = raw ? JSON.parse(raw) : undefined;
    const reply = (status: number, data: object) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (path === '/application') {
      const [h, p, sig] = auth!.replace('Bearer ', '').split('.');
      const app = seen.findLast((r) => r.path === '/api/applications')!.body;
      const ok = createVerify('RSA-SHA256').update(`${h}.${p}`).verify(createPublicKey(app.certificate), sig!, 'base64url');
      return ok ? reply(200, { active, redirect_urls: app.redirect_urls }) : reply(401, {});
    }
    seen.push({ path, auth, body });
    if (path === '/users/u1') return profileMisses-- > 0 ? reply(404, {}) : reply(200, {});
    if (path.endsWith('/emailLinkSignin')) return body.oobCode === 'good-code_1' ? reply(200, { idToken: 'id-token', localId: 'u1' }) : reply(400, {});
    if (path === '/api/applications') return refuse ? reply(refuse, {}) : reply(200, { app_id: APP_ID });
    reply(200, {});
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  Object.assign(process.env, { KEEL_EB_API: base, KEEL_EB_PANEL: base, KEEL_EB_PROFILES: `${base}/users` });
});
after(() => server.close());
beforeEach(() => { seen = []; active = false; refuse = 0; profileMisses = 0; });

const returnUrl = () => new URL(seen.findLast((r) => r.path.endsWith('/getOobConfirmationCode'))!.body.continueUrl);

test('the emailed link creates an application that is used only once it is active', async () => {
  const db = openDb({ path: ':memory:' });
  db.prepare("INSERT INTO settings (key, value) VALUES ('eb_app_id', 'old-app'), ('eb_private_key', 'old-key')").run();
  await startSetup('me@example.com');
  assert.deepEqual(setupStatus(db), { step: 'email', email: 'me@example.com' });
  assert.equal(returnUrl().hostname, 'localhost');

  profileMisses = 1; // a brand-new account: wait for its profile before creating anything
  const params = returnUrl().searchParams;
  params.set('oobCode', 'good-code_1');
  await finishSetupFromLink(db, params);
  assert.deepEqual(seen.map((r) => r.path).slice(-3), ['/users/u1', '/users/u1', '/api/applications']);
  const sent = seen.at(-1)!;
  assert.equal(sent.auth, 'Bearer id-token');
  assert.deepEqual(sent.body.redirect_urls, ['https://127.0.0.1:4319/eb/callback']);
  assert.ok(!JSON.stringify(sent.body).includes('PRIVATE KEY'));

  assert.deepEqual(setupStatus(db), { step: 'link', email: 'me@example.com' });
  assert.deepEqual(await checkSetup(db), { active: false });
  assert.equal(configStatus(db).appId, 'old-app', 'the working setup stays until the new one works');
  active = true;
  assert.deepEqual(await checkSetup(db), { active: true });
  assert.equal(configStatus(db).appId, APP_ID);
  assert.equal(setupStatus(db), null);
  db.close();
});

test('a link from elsewhere, a used link and a refused application change nothing', async () => {
  const db = openDb({ path: ':memory:' });
  await startSetup('me@example.com');
  assert.throws(() => finishSetupFromLink(db, new URLSearchParams({ state: 'guess', oobCode: 'good-code_1' })), /does not belong/);
  await assert.rejects(finishSetupFromPaste(db, 'https://enablebanking.com/'), /not the whole/);
  await assert.rejects(finishSetupFromPaste(db, 'https://x.example/?oobCode=used'), /works once/);
  assert.ok(!seen.some((r) => r.path === '/api/applications'));

  refuse = 401;
  await assert.rejects(finishSetupFromPaste(db, `https://x.example/?link=${encodeURIComponent('https://y.example/?a=1&oobCode=good-code_1&b=2')}`), /accept its terms/);
  assert.equal(setupStatus(db), null);
  await assert.rejects(finishSetupFromPaste(db, 'https://x.example/?oobCode=good-code_1'), /Start again/);

  await startSetup('me@example.com');
  cancelSetup(db);
  assert.equal(setupStatus(db), null);
  db.close();
});

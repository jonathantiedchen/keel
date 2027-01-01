// Starts Keel the way a person does and checks that it answers. Used by CI on macOS, Linux and Windows:
//   node .github/start-check.mjs demo         npm run demo
//   node .github/start-check.mjs start        npm start with empty data, twice: the second start needs the stored key
//   node .github/start-check.mjs app          the same with build-mac/Keel.app, ended by force: its server must stop too
//   node .github/start-check.mjs no-keychain  npm start must refuse, say why and create no database
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Entry } from '@napi-rs/keyring';

const PORT = 4395, WINDOWS = process.platform === 'win32';
const data = mkdtempSync(join(realpathSync(tmpdir()), 'keel-start-'));
const file = join(data, 'keel.db');

const up = () => fetch(`http://127.0.0.1:${PORT}/`).then(() => true, () => false);

function run(script) {
  const child = spawn(script === 'app' ? 'build-mac/Keel.app/Contents/MacOS/Keel' : `npm run ${script}`, { shell: script !== 'app', detached: !WINDOWS, env: { ...process.env, KEEL_PORT: String(PORT), KEEL_DATA_DIR: data, KEEL_QUIET: '1' } });
  const app = { output: '', code: undefined };
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { app.output += d; });
  const closed = new Promise((ok) => child.on('close', (code) => { app.code = code; ok(); }));
  app.stop = async () => { // npm and the server it started
    if (app.code === undefined) {
      if (script === 'app') child.kill('SIGKILL'); else if (WINDOWS) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']); else process.kill(-child.pid, 'SIGTERM');
    }
    await closed;
    if (script === 'app') {
      for (let i = 0; i < 25 && await up(); i++) await new Promise((ok) => setTimeout(ok, 200));
      assert.ok(!await up(), 'the server outlived the app');
    }
  };
  return app;
}

async function answers(script, accounts) {
  const app = run(script);
  try {
    let page;
    for (const end = Date.now() + 45_000; !page && app.code === undefined && Date.now() < end;) {
      page = await fetch(`http://127.0.0.1:${PORT}/`).then((r) => r.ok ? r.text() : undefined, () => undefined);
      if (!page) await new Promise((ok) => setTimeout(ok, 300));
    }
    assert.ok(page, `npm run ${script} does not answer:\n${app.output}`);
    const token = /keel-token" content="([^"]+)"/.exec(page)?.[1];
    const res = await fetch(`http://127.0.0.1:${PORT}/api/accounts`, { headers: { 'x-keel-token': token } });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).length, accounts);
    if (script === 'app') assert.match(app.output, /Not in Applications/); // build-mac is not: a person would be asked to move it
  } finally { await app.stop(); }
}

const mode = process.argv[2];
try {
  if (mode === 'demo') {
    await answers('demo', 3);
    assert.ok(!existsSync(file), 'the demo must not create a database');
  } else if (mode === 'start' || mode === 'app') {
    await answers(mode, 0);
    assert.ok(existsSync(file));
    await answers(mode, 0);
  } else if (mode === 'no-keychain') {
    const app = run('start');
    for (const end = Date.now() + 20_000; app.code === undefined && Date.now() < end;) await new Promise((ok) => setTimeout(ok, 200));
    const code = app.code;
    await app.stop();
    assert.ok(code, `Keel should have refused to start:\n${app.output}`);
    assert.match(app.output, /cannot use this computer's keychain.*password store/);
    assert.ok(!existsSync(file), 'no database without a key');
  } else throw new Error('Say demo, start, app or no-keychain');
  console.log(`${mode}: ok`);
} finally {
  if (mode !== 'demo') try { new Entry('keel', `db-key:${file}`, { linux: { store: 'secret-service' } }).deletePassword(); } catch { /* never stored */ }
  rmSync(data, { recursive: true, force: true, maxRetries: 5 });
}

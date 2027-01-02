// Tests the Update button with the real build-mac/Keel.app, in a temporary folder, on another port and with a key of its own:
//   node mac/update-test.mjs
// Run it before every release: a broken updater cannot be repaired by an update.
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Entry } from '@napi-rs/keyring';

// The app's own Node has to create the test's key: if another one does, macOS asks for the password when the app reads it.
const NODE = realpathSync('build-mac/Keel.app/Contents/Resources/node');
if (realpathSync(process.execPath) !== NODE) process.exit(spawnSync(NODE, [import.meta.filename], { stdio: 'inherit' }).status ?? 1);

const PORT = 4396, FILES = 4397, page = `http://127.0.0.1:${PORT}/`;
const dir = mkdtempSync(join(realpathSync(tmpdir()), 'keel-update-test-')), data = join(dir, 'data'), app = join(dir, 'Keel.app');
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const run = promisify(execFile);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const inside = (a, path) => join(a, 'Contents/Resources/app', path);
const edit = (path, from, to) => { const s = readFileSync(path, 'utf8'); assert.match(s, from); writeFileSync(path, s.replace(from, to)); };
const version = (a) => execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', join(a, 'Contents/Info.plist')]).toString().trim();

/** A copy of the built app that trusts this test's key. */
async function copy(to, number, change = () => {}) {
  await run('cp', ['-cR', 'build-mac/Keel.app', to]);
  edit(inside(to, 'src/server/update.ts'), /PUBLIC_KEY = '[^']+'/, `PUBLIC_KEY = '${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}'`);
  if (number) {
    edit(inside(to, 'package.json'), /"version": "[^"]+"/, `"version": "${number}"`);
    await run('/usr/libexec/PlistBuddy', ['-c', `Set CFBundleShortVersionString ${number}`, join(to, 'Contents/Info.plist')]);
  }
  change(to);
  await run('codesign', ['--force', '--sign', '-', to]);
}
async function image(number, change) {
  const folder = mkdtempSync(join(dir, 'image-')), file = `${folder}.dmg`;
  await copy(join(folder, 'Keel.app'), number, change);
  await run('hdiutil', ['create', '-quiet', '-fs', 'HFS+', '-srcfolder', folder, '-format', 'UDRO', file]);
  rmSync(folder, { recursive: true });
  const body = readFileSync(file);
  rmSync(file);
  return { body, signature: sign(null, body, privateKey).toString('base64') };
}

let offer;
const server = createServer((req, res) => res.end(req.url === '/v99.0.0/Keel.dmg.sig' ? offer.signature : req.url === '/v99.0.0/Keel.dmg' ? offer.body : 'no')).listen(FILES, '127.0.0.1');
const token = () => fetch(page).then((r) => r.text()).then((t) => /keel-token" content="([^"]+)"/.exec(t)?.[1], () => undefined);
async function until(what, f, seconds = 180) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) { const v = await f(); if (v) return v; }
  throw new Error(`Timeout: ${what}\n${output}\n${existsSync(join(data, 'keel.log')) ? readFileSync(join(data, 'keel.log'), 'utf8') : ''}`);
}
const call = async (method, path) => { const r = await fetch(page + path, { method, headers: { 'x-keel-token': await until('an answer', token) } }); return { status: r.status, body: await r.json() }; };
const pids = () => { try { return execFileSync('pgrep', ['-f', `^${app}/Contents/MacOS/Keel`]).toString().trim().split('\n').map(Number); } catch { return []; } };
let output = '';
const settings = async (f) => { // the same database file, as the app would open it
  process.env.KEEL_DATA_DIR = data;
  const { openDb } = await import('../src/core/db.ts'), client = await import('../src/ai/client.ts'), db = openDb();
  try { return f(db, client); } finally { db.close(); }
};

try {
  const [good, other, broken] = await Promise.all([
    image('99.0.0'), image('98.0.0'),
    image('99.0.0', (a) => writeFileSync(inside(a, 'src/server/main.ts'), 'console.error("broken on purpose"); process.exit(1);')),
    copy(app),
  ]);
  const before = version(app);
  await settings((db, { putSetting }) => { putSetting(db, 'update_latest', '99.0.0'); putSetting(db, 'update_checked', String(Date.now())); putSetting(db, 'test', 'kept'); });
  const child = spawn(join(app, 'Contents/MacOS/Keel'), { env: { ...process.env, KEEL_PORT: String(PORT), KEEL_DATA_DIR: data, KEEL_QUIET: '1', KEEL_UPDATE_FILES: `http://127.0.0.1:${FILES}/` } });
  child.stderr.on('data', (d) => { output += d; });
  let now = await until('first start', token);
  const same = async (what) => { assert.equal(await token(), now, what); assert.equal(version(app), before); assert.ok(!existsSync(join(dir, '.Keel-update.app')), `${what}: leftovers`); console.log(`ok: ${what}`); };

  offer = { body: Buffer.from(good.body), signature: good.signature };
  offer.body[offer.body.length >> 1] ^= 1;
  let r = await call('POST', 'api/updates/install');
  assert.equal(r.status, 400); assert.match(r.body.error, /signature/);
  await same('one changed byte is refused');

  offer = other;
  r = await call('POST', 'api/updates/install');
  assert.equal(r.status, 400); assert.match(r.body.error, /contains Keel 98\.0\.0/);
  await same('another signed version is refused');

  offer = broken;
  assert.equal((await call('POST', 'api/updates/install')).status, 200);
  now = await until('the old version again', async () => { const t = await token(); return t !== now && t; });
  await until('the message', () => /Update failed: The new version did not start/.test(output));
  await same('a version that does not start is taken back');
  assert.deepEqual(pids(), [child.pid]);

  offer = good;
  const leave = new AbortController(); // the page is closed while the update runs
  const left = fetch(`${page}api/updates/install`, { method: 'POST', headers: { 'x-keel-token': now }, signal: leave.signal }).catch((e) => e.name);
  await sleep(300);
  leave.abort();
  assert.equal(await left, 'AbortError');
  await until('the new version', async () => { const t = await token(); return t && t !== now; });
  await until('the old app ends', () => child.exitCode !== null);
  assert.equal(version(app), '99.0.0');
  assert.equal((await call('GET', 'api/updates')).body.latest, null);
  assert.equal(pids().length, 1);
  assert.ok(!existsSync(join(dir, '.Keel-update.app')));
  console.log('ok: a good version takes over, even with the page closed, and the old one is gone');
  for (const p of pids()) process.kill(p, 'SIGKILL');
  await until('its server stops', async () => !(await token()));
  assert.equal(await settings((db, { getSetting }) => getSetting(db, 'test')), 'kept');
  console.log('ok: the data is kept');
} finally {
  for (const p of pids()) process.kill(p, 'SIGKILL');
  server.close();
  server.closeAllConnections();
  await sleep(1000);
  try { new Entry('keel', `db-key:${join(data, 'keel.db')}`).deletePassword(); } catch { /* never stored */ }
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); // a copy may still be running
}

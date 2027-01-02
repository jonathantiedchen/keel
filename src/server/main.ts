// Local web server: binds 127.0.0.1 only, checks the Host header (DNS rebinding) and requires a
// per-run token on every API call, which only the page served here can read.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { defaultDbPath, keychainKey, openDb } from '../core/db.ts';
import { HttpError, handleApi, isWriting } from './api.ts';
import { prepareUpdate, UPDATE_READY } from './update.ts';
import { createBoth } from './https.ts';
import { UserError, completeConnection } from '../connectors/enablebanking.ts';
import { finishSetupFromLink } from '../connectors/ebsetup.ts';
import { categoriseInBackground } from '../ai/categorise.ts';
import { pickModel } from '../ai/client.ts';
import { completeChatgpt, completeOpenrouter } from '../ai/signin.ts';
import { checkForUpdate, updateStatus } from '../connectors/updates.ts';
import { completeParqet } from '../connectors/parqet.ts';
import { autoBackupIfDue } from '../core/autobackup.ts';
import { demoRefusal, seedDemo } from '../core/demo.ts';
import { recordNetWorth } from '../core/networth.ts';

const DEMO = process.argv.includes('--demo') || !!process.env.KEEL_DEMO; // sample data in memory, on its own port: never opens your database or keychain
const PORT = Number(process.env.KEEL_PORT ?? (DEMO ? 4330 : 4319));
const PROD = process.argv.includes('--production') || process.env.NODE_ENV === 'production';
const ROOT = resolve(import.meta.dirname, '../..');
const MAX_BODY = 20 * 1024 * 1024;
const token = randomBytes(24).toString('base64url');
const allowedHosts = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

/** For what the person can fix: a plain sentence instead of a stack trace. */
function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

if (process.argv.includes('--check-key')) { // the Mac app, before it stops the background service: may this Node.js read the key?
  try { keychainKey(defaultDbPath()); } catch (e) { stop((e as Error).message); }
  process.exit(0);
}
if (PROD && !existsSync(join(ROOT, 'dist/index.html'))) stop('Keel is not built yet. Run "npm run build" first, then start it again.');

function openData() {
  try { return openDb(DEMO ? { path: ':memory:' } : {}); } catch (e) { stop((e as Error).message); }
}
const db = openData();
if (DEMO) seedDemo(db);

const vite = PROD ? null : await (await import('vite')).createServer({
  configFile: join(ROOT, 'vite.config.ts'),
  server: { middlewareMode: true, hmr: { port: PORT + 1, host: '127.0.0.1' } },
  appType: 'custom',
});

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((ok, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { fail(new HttpError(413, 'Body too large')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
    req.on('error', fail);
  });
}

function send(res: ServerResponse, status: number, body: string | Buffer, type: string) {
  res.writeHead(status, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    ...(PROD ? { 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'" } : {}),
  });
  res.end(body);
}

async function indexHtml(url: string): Promise<string> {
  let html = await readFile(PROD ? join(ROOT, 'dist/index.html') : join(ROOT, 'web/index.html'), 'utf8');
  if (vite) html = await vite.transformIndexHtml(url, html);
  return html.replace('</head>', `<meta name="keel-token" content="${token}">${DEMO ? '<meta name="keel-demo">' : ''}</head>`);
}

const TYPES: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

let updating: Promise<void> | null = null; // asking again, as after a lost connection, waits for the same one
/** Ends with the new app in place beside this one and no change running. */
async function installUpdate() {
  const { latest, by } = updateStatus(db);
  if (!latest || by !== 'app' || !ROOT.endsWith('.app/Contents/Resources/app')) throw new HttpError(400, 'There is no update for this Keel to install.');
  try {
    await prepareUpdate(latest, resolve(ROOT, '../../..'));
    while (isWriting(db)) await new Promise((ok) => setTimeout(ok, 250)); // such as a sync
  } catch (e) {
    throw e instanceof UserError ? new HttpError(400, e.message) : new HttpError(500, `The update did not work (${(e as Error).message.trim()}). Nothing has changed.`);
  }
}

const server = createBoth(async (req, res) => {
  try {
    if (!allowedHosts.has(req.headers.host ?? '')) return send(res, 421, 'Misdirected request', 'text/plain');
    const url = new URL(req.url ?? '/', `http://${req.headers.host}`);

    if (url.pathname.startsWith('/api/')) {
      if (req.headers['x-keel-token'] !== token) return send(res, 401, JSON.stringify({ error: 'Missing or wrong token' }), 'application/json');
      const refused = DEMO && demoRefusal(req.method ?? 'GET', url.pathname);
      if (refused) throw new HttpError(400, refused);
      if (url.pathname === '/api/updates/install' && req.method === 'POST') {
        await (updating ??= installUpdate().finally(() => { updating = null; }));
        setTimeout(() => shutdown(UPDATE_READY), 500); // after the answer, and also when the page was closed meanwhile
        return send(res, 200, '{"ok":true}', 'application/json');
      }
      const result = await handleApi(db, req.method ?? 'GET', url, () => readBody(req));
      return send(res, 200, JSON.stringify(result), 'application/json');
    }

    // The bank, Parqet, ChatGPT, OpenRouter or Enable Banking's email sends the browser here after sign-in. No token (it is a top-level navigation); the one-time state guards it.
    if (['/eb/callback', '/parqet/callback', '/eb/setup', '/ai/chatgpt/callback', '/ai/openrouter/callback'].includes(url.pathname) && req.method === 'GET') {
      let message: string, done = false;
      try {
        if (url.pathname === '/eb/setup') {
          await finishSetupFromLink(db, url.searchParams);
          message = 'Signed in. Keel created your bank access. Go back to Keel for the next step: linking your accounts.';
        } else if (url.pathname === '/ai/chatgpt/callback') {
          await completeChatgpt(db, url.searchParams);
          await pickModel(db).catch(() => {}); // Settings offers the list again
          done = true;
          message = 'You are using your ChatGPT plan. What you do with AI in Keel counts towards it. You can set a limit in ChatGPT under Settings → Usage.';
        } else if (url.pathname === '/ai/openrouter/callback') {
          await completeOpenrouter(db, url.searchParams);
          done = true;
          message = 'Connected OpenRouter. What Keel does with it is paid from your OpenRouter credits.';
        } else if (url.pathname === '/parqet/callback') {
          const r = await completeParqet(db, url.searchParams);
          message = `Connected Parqet: ${r.portfolios} portfolio(s), ${r.inserted} new trades.${r.syncError ? ` The first sync failed: ${r.syncError}` : ''}`;
        } else {
          const r = await completeConnection(db, url.searchParams);
          categoriseInBackground(db);
          done = !r.syncError;
          message = !r.accounts ? `You signed in at ${r.bank}, but no accounts came back. ${r.syncError}` : `Connected ${r.bank}: ${r.accounts} account(s), ${r.inserted} new transactions.${r.syncError ? ` The first sync failed: ${r.syncError}` : ''}`;
        }
      } catch (e) {
        message = `Could not connect: ${(e as Error).message}`;
      }
      const esc = message.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
      return send(res, 200, `<!doctype html><meta charset="utf-8"><title>Keel</title><p>${esc}</p><p>${done ? 'You can close this tab: Keel goes on in the tab you started from. ' : ''}<a href="http://${req.headers.host}/">Back to Keel</a></p>${done ? '<script src="/close-tab.js"></script>' : ''}`, 'text/html; charset=utf-8');
    }

    if (url.pathname === '/' || url.pathname === '/index.html') return send(res, 200, await indexHtml(url.pathname), 'text/html; charset=utf-8');
    if (vite) return vite.middlewares(req, res, () => send(res, 404, 'Not found', 'text/plain'));

    const file = normalize(join(ROOT, 'dist', url.pathname));
    if (!file.startsWith(join(ROOT, 'dist'))) return send(res, 400, 'Bad path', 'text/plain');
    try {
      send(res, 200, await readFile(file), TYPES[extname(file)] ?? 'application/octet-stream');
    } catch {
      send(res, 404, 'Not found', 'text/plain');
    }
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    send(res, status, JSON.stringify({ error: status === 500 && !(e instanceof HttpError) ? 'Internal error' : (e as Error).message }), 'application/json');
  }
});

server.on('error', (e: NodeJS.ErrnoException) => stop(e.code === 'EADDRINUSE'
  ? `Port ${PORT} is already in use. Keel may be running already: open http://127.0.0.1:${PORT}. If another program uses the port, stop it, or set KEEL_PORT to another number.`
  : `Keel could not start: ${e.message}`));
server.listen(PORT, '127.0.0.1', () => console.log(`Keel${DEMO ? ' demo (made-up data, kept in memory)' : ''} running at http://127.0.0.1:${PORT}`));

// Automatic sync (off unless switched on): checks every 10 minutes whether it is due. Busy with another change: next check.
// Each check also records today's net worth, so the history has a point for every day Keel runs.
const autoSync = () => handleApi(db, 'POST', new URL('http://localhost/api/sync/auto'), async () => '').catch((e) => {
  if (!(e instanceof HttpError && e.status === 409)) console.error('Automatic sync failed:', (e as Error).message);
}).finally(() => { try { recordNetWorth(db); } catch (e) { console.error('Recording net worth failed:', (e as Error).message); } });
setTimeout(autoSync, 30_000).unref();
setInterval(autoSync, 10 * 60_000).unref();
// Automatic backups (off unless switched on), checked just as often. A failed one is shown under "Needs you".
const autoBackup = () => autoBackupIfDue(db).catch((e: Error) => console.error('Automatic backup failed:', e.message));
setTimeout(autoBackup, 60_000).unref();
setInterval(autoBackup, 10 * 60_000).unref();
// Once a day, unless switched off: is there a newer Keel? The demo connects to nothing.
if (!DEMO) {
  const update = () => checkForUpdate(db).catch((e: Error) => console.error('Looking for a new version failed:', e.message));
  setTimeout(update, 90_000).unref();
  setInterval(update, 60 * 60_000).unref();
}

const shutdown = (code = 0) => { server.close(); void vite?.close(); db.close(); process.exit(code); };
process.on('SIGINT', () => shutdown());
process.on('SIGTERM', () => shutdown());
if (process.env.KEEL_APP) process.stdin.on('end', () => shutdown()).resume(); // started by the Mac app: stop when it is gone, even after a crash

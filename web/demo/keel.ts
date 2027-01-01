// Keel's server inside the page: requests to /api/ are answered here, by the same code as in the app. Nothing goes out.
import './node.ts';
import { openDb, type Db } from '../../src/core/db.ts';
import { demoRefusal, seedDemo } from '../../src/core/demo.ts';
import { handleApi, HttpError } from '../../src/server/api.ts';
import { analyse, keely } from './keely.ts';

/** What the demo on a website can't do on top of `npm run demo`: it takes no keys, asks no AI model and makes no files. */
function refusal(method: string, path: string): string | null {
  if (method === 'GET') return null;
  if (/^\/api\/(settings\/ai|funds|ai\/categoris|budget\/[\d-]+\/links)/.test(path)) return 'Not in this demo: it takes no keys and asks no AI model. In your own Keel, this works with the AI you choose.';
  return demoRefusal(method, path) || /^\/api\/(backups|manual\/\d+\/estimate)/.test(path) ? 'Not in this demo: it connects to nothing and saves no files. In your own Keel, this works.' : null;
}

export async function answer(db: Db, method: string, url: URL, body: string): Promise<{ status: number; body: unknown }> {
  try {
    const refused = refusal(method, url.pathname);
    if (refused) throw new HttpError(400, refused);
    if (url.pathname === '/api/chat') {
      const { messages, locale } = JSON.parse(body) as { messages: { text: string }[]; locale?: string };
      return { status: 200, body: keely(db, messages.at(-1)!.text, locale) };
    }
    if (method === 'POST' && url.pathname === '/api/insights') return { status: 200, body: await analyse(db, (JSON.parse(body) as { locale?: string }).locale) };
    return { status: 200, body: await handleApi(db, method, url, async () => body) };
  } catch (e) {
    if (e instanceof HttpError) return { status: e.status, body: { error: e.message } };
    console.error(e);
    return { status: 500, body: { error: 'Internal error' } };
  }
}

export function start(): void {
  const db = openDb({ path: ':memory:' });
  seedDemo(db);
  globalThis.fetch = async (path, init) => {
    const url = new URL(String(path), 'http://keel.invalid');
    if (url.host !== 'keel.invalid') throw new TypeError('The demo connects to nothing.');
    const r = await answer(db, init?.method ?? 'GET', url, String(init?.body ?? ''));
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } });
  };
}

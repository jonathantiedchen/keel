// Guided Enable Banking setup: the person signs in with an emailed link and Keel creates their own application.
// Same calls as Enable Banking's command-line tool (github.com/enablebanking/enablebanking-cli). They are not part of
// its documented API, so the setup by hand always stays available. The order of the steps follows BankMCP
// (github.com/noskillish/bankmcp, MIT, © 2026 Nils Smed).
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import type { Db } from '../core/db.ts';
import { defaultRedirectUrl, EbError, isActive, saveConfig, UserError, type EbConfig } from './enablebanking.ts';

const panel = () => process.env.KEEL_EB_PANEL ?? 'https://enablebanking.com';
const profiles = () => process.env.KEEL_EB_PROFILES ?? 'https://firestore.googleapis.com/v1/projects/enablebanking/databases/(default)/documents/users';
const LINK_TTL_MS = 30 * 60_000;
const NEW_APP = 'eb_new_app';
// shortcut: Enable Banking wants a privacy and a terms page per application; these need the repository to be public.
const PAGES = 'https://github.com/jonathantiedchen/keel';

type NewApp = EbConfig & { email: string };
let waiting: { email: string; state: string; until: number } | undefined; // one person, one setup at a time

const newApp = (db: Db): NewApp | undefined => {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(NEW_APP) as { value: string } | undefined;
  return row && JSON.parse(row.value);
};

/** Where the guided setup stands: waiting for the emailed link, or for accounts to be linked. Never the key. */
export function setupStatus(db: Db): { step: 'email' | 'link'; email: string } | null {
  if (waiting && waiting.until > Date.now()) return { step: 'email', email: waiting.email };
  const app = newApp(db);
  return app ? { step: 'link', email: app.email } : null;
}

export function cancelSetup(db: Db): void {
  waiting = undefined;
  db.prepare('DELETE FROM settings WHERE key = ?').run(NEW_APP);
}

/** Has Enable Banking email the sign-in link. It leads back to Keel, on localhost: the only place it may lead to. */
export async function startSetup(email: string): Promise<void> {
  const state = randomBytes(24).toString('base64url');
  const continueUrl = `http://localhost:${process.env.KEEL_PORT ?? 4319}/eb/setup?state=${state}`;
  await post('/api/relyingparty/getOobConfirmationCode', { requestType: 'EMAIL_SIGNIN', email, continueUrl, canHandleCodeInApp: true }, (status, text) =>
    /INVALID_EMAIL/.test(text) ? 'Enable Banking did not accept that email address.'
    : status === 429 || /TOO_MANY|QUOTA/.test(text) ? 'Enable Banking sent several links to that address already. Wait a few minutes and try again.'
    : `Enable Banking could not send the sign-in link (error ${status}). Try again later, or set it up by hand.`);
  waiting = { email, state, until: Date.now() + LINK_TTL_MS };
}

/** The link was clicked: the browser arrives with the state Keel gave out. */
export function finishSetupFromLink(db: Db, params: URLSearchParams): Promise<void> {
  if (!waiting || params.get('state') !== waiting.state) throw new UserError('This sign-in link does not belong to the setup running in Keel. Start again there.');
  return finishSetup(db, params.get('oobCode') ?? '');
}

/** The link was pasted from the email, where its code may sit inside another, encoded address. */
export function finishSetupFromPaste(db: Db, link: string): Promise<void> {
  let text = link;
  for (let i = 0; i < 3; i++) try { text = decodeURIComponent(text); } catch { break; }
  return finishSetup(db, /[?&]oobCode=([\w-]+)/.exec(text)?.[1] ?? '');
}

async function finishSetup(db: Db, oobCode: string): Promise<void> {
  if (!waiting || waiting.until < Date.now()) throw new UserError('This setup took longer than 30 minutes or was stopped. Start again in Keel.');
  if (!oobCode) throw new UserError('That is not the whole sign-in link. Copy it again from the email.');
  const { email } = waiting;
  const user = await post<{ idToken: string; localId?: string }>('/api/relyingparty/emailLinkSignin', { oobCode, email }, () =>
    'Enable Banking did not accept the sign-in link. A link works once: start again to get a new one.');
  waiting = undefined; // the link is used up, whatever happens next
  await profileReady(user);

  const redirectUrl = defaultRedirectUrl().replace(/^http:/, 'https:'); // production applications must use https
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const { app_id: appId } = await post<{ app_id: string }>('/api/applications', {
    certificate: publicKey, name: 'Keel', environment: process.env.KEEL_EB_ENVIRONMENT ?? 'PRODUCTION', redirect_urls: [redirectUrl],
    description: 'Reads my own accounts into Keel on my computer.', gdpr_email: email,
    privacy_url: `${PAGES}#how-your-data-is-handled`, terms_url: `${PAGES}/blob/main/LICENSE`,
  }, (status) => status === 401
    ? "Enable Banking signed you in but did not create the application. If your account is new, sign in at enablebanking.com, accept its terms, then start again here."
    : `Enable Banking did not create the application (error ${status}). Start again, or set it up by hand.`, user.idToken);
  if (!appId) throw new UserError('Enable Banking did not say which application it created. Set it up by hand.');
  // Kept apart from the setup in use, which it replaces only once it works.
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    .run(NEW_APP, JSON.stringify({ appId, privateKey, redirectUrl, email } satisfies NewApp));
}

/** Takes the new application into use once accounts are linked to it, which is what activates it. */
export async function checkSetup(db: Db): Promise<{ active: boolean }> {
  const app = newApp(db);
  if (!app) return { active: false };
  try {
    if (!await isActive(app)) return { active: false };
  } catch (e) {
    throw new UserError(e instanceof EbError && [401, 403, 404].includes(e.status)
      ? 'Enable Banking does not know this application. If you deleted it there, start over.'
      : `Enable Banking could not be asked (${(e as Error).message}). Try again in a moment.`);
  }
  await saveConfig(db, app);
  db.prepare('DELETE FROM settings WHERE key = ?').run(NEW_APP);
  return { active: true };
}

/** A new account's profile appears a moment after its first sign-in; an application created before that is never listed. */
async function profileReady(user: { idToken: string; localId?: string }): Promise<void> {
  if (!user.localId) return;
  for (let i = 0; i < 12; i++) {
    const res = await fetch(`${profiles()}/${encodeURIComponent(user.localId)}`, { headers: { Authorization: `Bearer ${user.idToken}` }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (res?.status !== 404) return; // there, or not readable: go on either way
    await new Promise((ok) => setTimeout(ok, 1500));
  }
}

async function post<T>(path: string, body: object, explain: (status: number, text: string) => string, idToken?: string): Promise<T> {
  let res: Response, text: string;
  try {
    res = await fetch(panel() + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}) },
      body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    });
    text = await res.text();
  } catch (e) { throw new UserError(`Enable Banking could not be reached (${(e as Error).message}).`); }
  if (!res.ok) throw new UserError(explain(res.status, text));
  try { return JSON.parse(text || '{}') as T; } catch { throw new UserError('Enable Banking gave an answer Keel does not understand. Set it up by hand.'); }
}

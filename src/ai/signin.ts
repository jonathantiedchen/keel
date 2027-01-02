// Two ways to set up AI without copying a key. "Sign in with ChatGPT" lets Keel use the person's own ChatGPT plan, which
// OpenAI allows for open-source apps that run locally (https://developers.openai.com/siwc/token-sharing-open-source).
// OpenRouter makes a key for Keel after the person agrees. Both are OAuth with PKCE; tokens live inside the encrypted database.
import { createHash, createPublicKey, randomBytes, randomUUID, verify, type JsonWebKeyInput } from 'node:crypto';
import type { Db } from '../core/db.ts';
import { UserError } from '../connectors/enablebanking.ts';
import { saveAiSettings } from './client.ts';

const ISSUER = 'https://auth.openai.com';
const RESOURCE = 'https://api.openai.com/v1';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const STATE_TTL_MS = 30 * 60_000;
const OPENROUTER_LIMIT = '5'; // US dollars; only filled in, the person can change it
const OPENROUTER_MODEL = 'anthropic/claude-haiku-5.5'; // small and cheap; used until the person picks another

const port = () => process.env.KEEL_PORT ?? 4319;
const chatgptRedirect = () => `http://127.0.0.1:${port()}/ai/chatgpt/callback`; // OpenAI takes no "localhost", and the path must stay the same
const openrouterRedirect = () => `http://localhost:${port()}/ai/openrouter/callback`; // OpenRouter documents "localhost"

const get = (db: Db, key: string) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value;
const put = (db: Db, key: string, value: string) =>
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);
const drop = (db: Db, key: string) => db.prepare('DELETE FROM settings WHERE key = ?').run(key);

interface Pending { kind: 'chatgpt' | 'openrouter'; state: string; verifier: string; nonce: string; clientId: string | null; at: number; sorting?: boolean }
/** The account stays after signing out, so the next sign-in keeps the app and the weekly limit set for it in ChatGPT. */
interface Account { clientId: string; sub: string; email: string; access?: string; refresh?: string; expiresAt?: number; askAgain?: boolean }

const account = (db: Db): Account | null => { const raw = get(db, 'ai_chatgpt'); return raw ? JSON.parse(raw) as Account : null; };
const keep = (db: Db, { clientId, sub, email }: Account, more: Partial<Account> = {}) => put(db, 'ai_chatgpt', JSON.stringify({ clientId, sub, email, ...more }));

/** What the UI may see: whose plan it is, never a token. */
export const chatgptStatus = (db: Db) => { const a = account(db); return { signedIn: !!a?.access, email: a?.email ?? null }; };

function begin(db: Db, kind: Pending['kind'], clientId: string | null = null, sorting = false) {
  const p: Pending = { kind, clientId, sorting, state: randomBytes(24).toString('base64url'), nonce: randomBytes(24).toString('base64url'), verifier: randomBytes(48).toString('base64url'), at: Date.now() };
  put(db, 'ai_signin_pending', JSON.stringify(p));
  return { ...p, challenge: { code_challenge: createHash('sha256').update(p.verifier).digest('base64url'), code_challenge_method: 'S256' } };
}

/** The sign-in this redirect belongs to, which can be used once, and its code. */
function finish(db: Db, kind: Pending['kind'], params: URLSearchParams): Pending & { code: string } {
  const raw = get(db, 'ai_signin_pending'), p = raw ? JSON.parse(raw) as Pending : null;
  if (!p || p.kind !== kind || p.state !== params.get('state')) throw new UserError('The sign-in did not finish, or this link was already used. Start again in Settings → AI.');
  drop(db, 'ai_signin_pending');
  if (Date.now() - p.at > STATE_TTL_MS) throw new UserError('The sign-in took longer than 30 minutes. Start again in Settings → AI.');
  const error = params.get('error');
  if (error === 'access_denied') throw new UserError('You did not allow it, so nothing was connected.');
  const code = params.get('code');
  if (error || !code) throw new UserError(`The sign-in did not finish: ${params.get('error_description') ?? error ?? 'no code came back'}`);
  return { ...p, code };
}

/** Starts the ChatGPT sign-in: returns the URL to open. `other` signs in with another account than last time. */
export function startChatgpt(db: Db, other = false): { url: string } {
  const known = other ? null : account(db);
  const clientId = known?.clientId ?? (other ? null : get(db, 'ai_chatgpt_client')) ?? null;
  if (other) drop(db, 'ai_chatgpt_client');
  const p = begin(db, 'chatgpt', clientId);
  let host = get(db, 'ai_host_id');
  if (!host) put(db, 'ai_host_id', host = `urn:uuid:${randomUUID()}`); // random, says nothing about the person or computer
  const q = new URLSearchParams({
    ...(clientId ? { client_id: clientId, ...(known && { login_hint: known.email }), ...(known?.askAgain && { prompt: 'consent' }) } : { client_id: 'dynamic_agent_client', agent_name_hint: 'Keel' }),
    ext_agent_host_id: host, response_type: 'code', redirect_uri: chatgptRedirect(), resource: RESOURCE,
    scope: `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`, state: p.state, nonce: p.nonce, ...p.challenge,
  });
  return { url: `${ISSUER}/api/accounts/authorize?${q}` };
}

class TokenError extends UserError { code = ''; }

async function tokenRequest(form: Record<string, string>) {
  const res = await fetch(`${ISSUER}/api/accounts/oauth/token`, { method: 'POST', body: new URLSearchParams({ ...form, resource: RESOURCE }), signal: AbortSignal.timeout(30_000) })
    .catch(() => { throw new UserError('ChatGPT could not be reached. Check your connection and try again.'); });
  const d = await res.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; id_token?: string; expires_in?: number; scope?: string; error?: string | { code?: string; message?: string }; error_description?: string };
  if (!res.ok || !d.access_token) {
    const code = typeof d.error === 'string' ? d.error : d.error?.code ?? '';
    const e = new TokenError(`ChatGPT refused the sign-in: ${d.error_description ?? (typeof d.error === 'object' ? d.error.message : null) ?? (code || `HTTP ${res.status}`)}`);
    e.code = code;
    throw e;
  }
  return { ...d, access: d.access_token, expiresAt: Date.now() + (d.expires_in ?? 3600) * 1000 };
}

/** Who signed in, from the ID token, once its signature, issuer, audience, expiry and nonce are checked. */
async function identity(idToken: string, clientId: string, nonce: string): Promise<{ sub: string; email: string }> {
  const [head = '', body = '', signature = ''] = idToken.split('.');
  try {
    const part = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
    const { kid, alg } = part(head), claims = part(body);
    const { keys } = await (await fetch(`${ISSUER}/.well-known/jwks.json`, { signal: AbortSignal.timeout(30_000) })).json() as { keys: (JsonWebKeyInput['key'] & { kid?: string })[] };
    const key = keys.find((k) => k.kid === kid && k.kty === 'RSA');
    if (alg === 'RS256' && key && verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey({ key, format: 'jwk' }), Buffer.from(signature, 'base64url'))
      && claims.iss === ISSUER && [claims.aud].flat().includes(clientId) && claims.nonce === nonce && claims.exp * 1000 > Date.now() - 60_000 && claims.sub)
      return { sub: String(claims.sub), email: String(claims.email ?? '') };
  } catch { /* the same answer as for a token that is wrong */ }
  throw new UserError('Keel could not check who signed in to ChatGPT. Try again.');
}

/** Finishes the ChatGPT sign-in from the redirect's query, and makes the plan the connection for every AI feature. */
export async function completeChatgpt(db: Db, params: URLSearchParams): Promise<{ email: string }> {
  const p = finish(db, 'chatgpt', params), issued = params.get('client_id');
  const clientId = p.clientId ?? issued;
  if (!clientId || (p.clientId && issued && issued !== p.clientId)) throw new UserError('ChatGPT did not finish registering Keel. Try again.');
  const t = await tokenRequest({ grant_type: 'authorization_code', client_id: clientId, code: p.code, code_verifier: p.verifier, redirect_uri: chatgptRedirect() }).catch((e) => {
    if (!(e instanceof TokenError)) throw e;
    if (e.code === 'invalid_grant') put(db, 'ai_chatgpt_client', clientId); // the next try goes on with this registration, as OpenAI asks
    else drop(db, 'ai_chatgpt_client');
    throw new UserError(`This attempt did not work (${e.message}). Nothing was changed. Choose “Continue with ChatGPT” in Settings → AI to try again.`);
  });
  const who = { clientId, ...await identity(t.id_token ?? '', clientId, p.nonce) };
  const before = account(db);
  if (p.clientId && before && who.sub !== before.sub) throw new UserError('That is a different ChatGPT account than before. Choose “Use another account” in Settings → AI.');
  if (!t.scope?.split(' ').includes(PLAN_SCOPE)) {
    keep(db, who, { askAgain: true });
    throw new UserError('You signed in, but did not let Keel use your ChatGPT plan. Choose “Continue with ChatGPT” again and switch it on, or use another way.');
  }
  db.transaction(() => {
    keep(db, who, { access: t.access, refresh: t.refresh_token, expiresAt: t.expiresAt });
    put(db, 'ai_provider', 'chatgpt');
    drop(db, 'ai_chatgpt_client');
  })();
  return { email: who.email };
}

const ENDED = ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'];

async function refresh(db: Db, a: Account): Promise<string> {
  try {
    const t = await tokenRequest({ grant_type: 'refresh_token', client_id: a.clientId, refresh_token: a.refresh ?? '' });
    if (account(db)?.refresh === a.refresh) keep(db, a, { access: t.access, refresh: t.refresh_token ?? a.refresh, expiresAt: t.expiresAt }); // not if the person signed out meanwhile
    return t.access;
  } catch (e) {
    if (!(e instanceof TokenError && ENDED.includes(e.code))) throw e;
    if (account(db)?.refresh === a.refresh) keep(db, a);
    throw new UserError('Your ChatGPT sign-in has ended. Sign in again in Settings → AI.');
  }
}

// A refresh token works once, so requests at the same time share one refresh.
const refreshing = new WeakMap<Db, Promise<string>>();

/** An access token that is good for at least two more minutes. */
export async function chatgptToken(db: Db): Promise<string> {
  const a = account(db);
  if (!a?.access) throw new UserError('Sign in to ChatGPT in Settings → AI.');
  if (Date.now() < (a.expiresAt ?? 0) - 120_000) return a.access;
  const running = refreshing.get(db) ?? refresh(db, a).finally(() => refreshing.delete(db));
  refreshing.set(db, running);
  return running;
}

/** Ends the sign-in here and at OpenAI. `ended` is false when OpenAI did not confirm it. */
export async function signOutChatgpt(db: Db): Promise<{ ended: boolean }> {
  const a = account(db);
  if (!a) return { ended: true };
  keep(db, a);
  if (!a.refresh) return { ended: true };
  const res = await fetch(`${ISSUER}/api/accounts/oauth/revoke`, {
    method: 'POST', body: new URLSearchParams({ token: a.refresh, token_type_hint: 'refresh_token', client_id: a.clientId }), signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  return { ended: !!res?.ok };
}

/** Starts the OpenRouter sign-in: returns the URL to open. `sorting`: only for the decision model, so the AI in use stays. */
export function startOpenrouter(db: Db, sorting = false): { url: string } {
  const p = begin(db, 'openrouter', null, sorting);
  return { url: `https://openrouter.ai/auth?${new URLSearchParams({ callback_url: openrouterRedirect(), key_label: 'Keel', limit: OPENROUTER_LIMIT, state: p.state, ...p.challenge })}` };
}

/** Exchanges the code for a key made for Keel, and makes it the connection for every AI feature unless it is only for sorting. */
export async function completeOpenrouter(db: Db, params: URLSearchParams): Promise<void> {
  const p = finish(db, 'openrouter', params);
  const res = await fetch('https://openrouter.ai/api/v1/auth/keys', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: p.code, code_verifier: p.verifier, code_challenge_method: 'S256' }), signal: AbortSignal.timeout(30_000),
  }).catch(() => { throw new UserError('OpenRouter could not be reached. Check your connection and try again.'); });
  const { key } = await res.json().catch(() => ({})) as { key?: string };
  if (!res.ok || !key) throw new UserError(`OpenRouter gave Keel no key (HTTP ${res.status}). Try again.`);
  saveAiSettings(db, { provider: 'openrouter', apiKey: key, ...(p.sorting && { sorting: true }), ...(!get(db, 'ai_model_openrouter') && { model: OPENROUTER_MODEL }) });
}

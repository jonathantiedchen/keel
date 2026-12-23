// Enable Banking: PSD2 account information for N26, the Trade Republic cash account and most EU banks.
// Its restricted production mode allows personal use for your own accounts. Only booked transactions are imported.
import { createPrivateKey, createSign, randomBytes } from 'node:crypto';
import type { Db } from '../core/db.ts';
import { createAccount, importRows, type ImportRow } from '../core/ledger.ts';
import { parseAmount } from '../core/money.ts';
import { refreshFxAndPair } from './fx.ts';

const apiBase = () => process.env.KEEL_EB_API ?? 'https://api.enablebanking.com';
const STATE_TTL_MS = 30 * 60_000;
const RESYNC_OVERLAP_DAYS = 10; // banks book late; the fingerprint skips what is already there
const MAX_PAGES = 100;

/** An error the person can act on (bad input, unknown sign-in link): the API answers 400. */
export class UserError extends Error {}

/** An error answer from Enable Banking, with its code (EXPIRED_SESSION, ASPSP_RATE_LIMIT_EXCEEDED, …). */
export class EbError extends Error {
  status: number;
  code: string | undefined;
  constructor(status: number, code: string | undefined, message: string) { super(message); this.status = status; this.code = code; }
}

export interface EbConfig { appId: string; privateKey: string; redirectUrl: string }
export interface Bank { name: string; country: string; beta: boolean; maxConsentSeconds: number }
export interface EbTransaction {
  entry_reference?: string | null; transaction_id?: string | null; status?: string | null;
  transaction_amount: { amount: string; currency?: string };
  credit_debit_indicator?: 'CRDT' | 'DBIT';
  booking_date?: string | null; value_date?: string | null; transaction_date?: string | null;
  creditor?: { name?: string | null } | null; debtor?: { name?: string | null } | null;
  remittance_information?: string[] | null;
  creditor_account?: { iban?: string } | null; debtor_account?: { iban?: string } | null;
  creditor_account_additional_identification?: { identification: string; scheme_name: string } | null;
  debtor_account_additional_identification?: { identification: string; scheme_name: string } | null;
  reference_number?: string | null; bank_transaction_code?: unknown; exchange_rate?: unknown;
  balance_after_transaction?: unknown; merchant_category_code?: string | null;
}
interface SessionAccount { uid: string; identification_hash?: string; name?: string | null; product?: string | null; currency: string; account_id?: { iban?: string } | null }

export const defaultRedirectUrl = () => `http://127.0.0.1:${process.env.KEEL_PORT ?? 4319}/eb/callback`;

const setting = (db: Db, key: string) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value;

function config(db: Db): EbConfig {
  const appId = setting(db, 'eb_app_id');
  const privateKey = setting(db, 'eb_private_key');
  if (!appId || !privateKey) throw new UserError('Enable Banking is not set up yet.');
  return { appId, privateKey, redirectUrl: setting(db, 'eb_redirect_url') ?? defaultRedirectUrl() };
}

/** What the UI may see: never the key. */
export function configStatus(db: Db) {
  return { configured: !!setting(db, 'eb_private_key'), appId: setting(db, 'eb_app_id') ?? null, redirectUrl: setting(db, 'eb_redirect_url') ?? defaultRedirectUrl() };
}

/** Tests the application with Enable Banking and saves it only if it works. An empty key keeps the stored one. */
export async function saveConfig(db: Db, input: EbConfig): Promise<void> {
  const c = { ...input, privateKey: input.privateKey.trim() ? input.privateKey : setting(db, 'eb_private_key') ?? '' };
  let type: string | undefined;
  try { type = createPrivateKey(c.privateKey).asymmetricKeyType; } catch { /* reported below */ }
  if (type !== 'rsa') throw new UserError('That is not an RSA private key. Use the .pem file Enable Banking gave you when you created the application.');
  await testConfig(c);
  const put = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');
  db.transaction(() => {
    put.run('eb_app_id', c.appId);
    put.run('eb_private_key', c.privateKey);
    put.run('eb_redirect_url', c.redirectUrl);
  })();
}

/** Whether the application may read accounts: a new one may not until its owner links some. */
export const isActive = async (c: EbConfig): Promise<boolean> => (await call<{ active?: boolean }>(c, 'GET', '/application')).active !== false;

async function testConfig(c: EbConfig): Promise<void> {
  let app: { active?: boolean; redirect_urls?: string[] };
  try {
    app = await call(c, 'GET', '/application');
  } catch (e) {
    if (!(e instanceof EbError)) throw new UserError(`Not saved: Enable Banking could not be reached (${(e as Error).message}).`);
    if ([401, 403, 404].includes(e.status)) throw new UserError('Not saved: Enable Banking did not accept this application ID with this key. Check that both belong to the same application.');
    throw new UserError(`Not saved: Enable Banking could not test the application (${e.message}).`);
  }
  if (app.active === false) throw new UserError("Not saved: this application is not active yet. Link your own bank accounts in Enable Banking's control panel first.");
  if (app.redirect_urls && !app.redirect_urls.includes(c.redirectUrl))
    throw new UserError(`Not saved: ${c.redirectUrl} is not a redirect URL of this application. Enable Banking has: ${app.redirect_urls.join(', ') || 'none'}.`);
}

function jwt(c: EbConfig): string {
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${enc({ typ: 'JWT', alg: 'RS256', kid: c.appId })}.${enc({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: now, exp: now + 3600 })}`;
  return `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(c.privateKey, 'base64url')}`;
}

async function call<T>(c: EbConfig, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(apiBase() + path, {
    method,
    headers: { Authorization: `Bearer ${jwt(c)}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const data = await res.json().catch(() => ({})) as { message?: string; error?: string };
  if (!res.ok) throw new EbError(res.status, data.error, data.message ?? `HTTP ${res.status}`);
  return data as T;
}

export async function listBanks(db: Db, country: string): Promise<Bank[]> {
  if (!/^[A-Z]{2}$/.test(country)) throw new UserError('Country must be a two-letter code such as DE.');
  const r = await call<{ aspsps: { name: string; country: string; beta?: boolean; maximum_consent_validity?: number }[] }>(
    config(db), 'GET', `/aspsps?country=${country}&psu_type=personal`);
  return r.aspsps.map((a) => ({ name: a.name, country: a.country, beta: !!a.beta, maxConsentSeconds: a.maximum_consent_validity ?? 90 * 86_400 }));
}

/** Starts the bank's sign-in. Returns the URL to open; the bank sends the person back to the redirect URL. */
export async function startConnection(db: Db, bankName: string, country: string): Promise<{ url: string }> {
  const c = config(db);
  const bank = (await listBanks(db, country)).find((b) => b.name === bankName);
  if (!bank) throw new UserError(`Enable Banking has no bank called "${bankName}" in ${country}.`);
  const state = randomBytes(24).toString('base64url');
  const validUntil = new Date(Date.now() + bank.maxConsentSeconds * 1000 - 3_600_000).toISOString();
  const r = await call<{ url: string }>(c, 'POST', '/auth', {
    access: { valid_until: validUntil }, aspsp: { name: bank.name, country }, state, redirect_url: c.redirectUrl, psu_type: 'personal',
  });
  db.prepare(`DELETE FROM connections WHERE status = 'pending' AND created_at < datetime('now', '-1 day')`).run();
  db.prepare(`INSERT INTO connections (bank, country, status, state) VALUES (?, ?, 'pending', ?)`).run(bank.name, country, state);
  return { url: r.url };
}

/**
 * Finishes a sign-in from the redirect's query (code and state, or error). Links the bank's accounts:
 * one it has seen before (same account number hash) keeps its Keel account and history.
 */
export async function completeConnection(db: Db, params: URLSearchParams): Promise<{ id: number; bank: string; accounts: number; inserted: number; syncError?: string }> {
  const conn = db.prepare(`SELECT id, bank, created_at AS createdAt FROM connections WHERE state = ? AND status = 'pending'`)
    .get(params.get('state') ?? '') as { id: number; bank: string; createdAt: string } | undefined;
  if (!conn) throw new UserError('This sign-in link is unknown or was already used. Start connecting the bank again.');
  const fail = (message: string) => {
    db.prepare(`UPDATE connections SET status = 'failed', state = NULL, last_error = ? WHERE id = ?`).run(message, conn.id);
    return new UserError(message);
  };
  if (Date.now() - Date.parse(conn.createdAt.replace(' ', 'T') + 'Z') > STATE_TTL_MS) throw fail('The sign-in took longer than 30 minutes. Start again.');
  const error = params.get('error');
  if (error) throw fail(`The bank sign-in did not finish: ${params.get('error_description') ?? error}`);
  const code = params.get('code');
  if (!code) throw fail('The bank sent no authorisation code back.');

  const s = await call<{ session_id: string; accounts: SessionAccount[]; access: { valid_until: string } }>(config(db), 'POST', '/sessions', { code });
  db.transaction(() => {
    db.prepare(`UPDATE connections SET status = 'active', state = NULL, session_id = ?, valid_until = ? WHERE id = ?`).run(s.session_id, s.access.valid_until, conn.id);
    for (const a of s.accounts) linkAccount(db, conn.id, conn.bank, a);
    // A renewed consent took over the old connection's accounts; drop the empty old one.
    db.prepare(`DELETE FROM connections WHERE id != ? AND bank = ? AND status != 'pending'
      AND NOT EXISTS (SELECT 1 FROM accounts WHERE connection_id = connections.id)`).run(conn.id, conn.bank);
  })();
  try {
    return { id: conn.id, bank: conn.bank, accounts: s.accounts.length, ...(await syncConnection(db, conn.id)) };
  } catch (e) {
    return { id: conn.id, bank: conn.bank, accounts: s.accounts.length, inserted: 0, syncError: (e as Error).message };
  }
}

function linkAccount(db: Db, connectionId: number, bank: string, a: SessionAccount) {
  const hash = a.identification_hash ? `${bank}\u001f${a.identification_hash}` : null; // only the same bank re-links an account
  const known = hash ? db.prepare('SELECT id FROM accounts WHERE external_hash = ?').get(hash) as { id: number } | undefined : undefined;
  let id = known?.id;
  if (!id) {
    const iban = a.account_id?.iban;
    const base = [bank, a.name ?? a.product ?? (iban ? `…${iban.slice(-4)}` : '')].filter(Boolean).join(' ');
    let name = base;
    for (let n = 2; db.prepare('SELECT 1 FROM accounts WHERE name = ?').get(name); n++) name = `${base} ${n}`;
    id = createAccount(db, { name, currency: a.currency, kind: /trade republic/i.test(bank) ? 'broker' : 'bank' });
  }
  db.prepare('UPDATE accounts SET connection_id = ?, external_uid = ?, external_hash = coalesce(?, external_hash) WHERE id = ?')
    .run(connectionId, a.uid, hash, id);
}

/** Maps a booked transaction to a ledger row; anything not booked is skipped. */
export function toRow(t: EbTransaction, accountCurrency: string): ImportRow | null {
  if (t.status && t.status !== 'BOOK') return null;
  const date = (t.booking_date ?? t.value_date ?? t.transaction_date)?.slice(0, 10);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))) throw new UserError('A booked transaction has no valid date; sync stopped to avoid dropping it.');
  if (t.credit_debit_indicator !== 'DBIT' && t.credit_debit_indicator !== 'CRDT') throw new UserError('A booked transaction has no debit/credit indicator; sync stopped to avoid reversing its meaning.');
  const currency = t.transaction_amount.currency ?? accountCurrency;
  const minor = Math.abs(parseAmount(t.transaction_amount.amount, '.', currency));
  const out = t.credit_debit_indicator === 'DBIT';
  return {
    date, currency, amount: out && minor ? -minor : minor,
    counterparty: ((out ? t.creditor?.name : t.debtor?.name) ?? '').trim(),
    description: (t.remittance_information ?? []).join(' ').trim(),
    // transaction_id is a volatile details handle, explicitly not a stable identity (Enable Banking docs).
    ref: t.entry_reference || undefined,
    counterpartyAccount: (out ? t.creditor_account?.iban : t.debtor_account?.iban)?.replace(/\s/g, '').toUpperCase(),
    source: { provider: 'enablebanking', key: t.entry_reference || '', evidence: transactionEvidence(t) },
  };
}

/** Persist only reconciliation evidence, not unrelated personal/contact fields. */
function transactionEvidence(t: EbTransaction): Record<string, unknown> {
  return { creditor_name: t.creditor?.name, debtor_name: t.debtor?.name, ...Object.fromEntries([
    'entry_reference', 'status', 'transaction_amount', 'credit_debit_indicator', 'booking_date', 'value_date',
    'transaction_date', 'remittance_information', 'creditor_account', 'debtor_account',
    'creditor_account_additional_identification', 'debtor_account_additional_identification',
    'reference_number', 'bank_transaction_code', 'exchange_rate', 'balance_after_transaction', 'merchant_category_code',
  ].map(k => [k, (t as unknown as Record<string, unknown>)[k]]).filter(([,v]) => v !== undefined && v !== null)) };
}

export interface BankBalance {
  balance_amount: { amount: string; currency: string }; balance_type?: string;
  reference_date?: string | null; last_change_date_time?: string | null;
}

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

const BALANCE_PREFERENCE = ['ITBD', 'CLBD', 'OPBD', 'ITAV', 'CLAV', 'XPCD'];

/** Picks the most useful balance the bank reports: booked balances first, then available ones. */
export function pickBalance(balances: BankBalance[]) {
  const sorted = [...balances].sort((a, b) => {
    const ia = BALANCE_PREFERENCE.indexOf(a.balance_type ?? ''), ib = BALANCE_PREFERENCE.indexOf(b.balance_type ?? '');
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const b = sorted[0];
  if (!b) return null;
  return { amount: parseAmount(b.balance_amount.amount, '.', b.balance_amount.currency), currency: b.balance_amount.currency, at: b.last_change_date_time ?? b.reference_date ?? new Date().toISOString() };
}

/** Fetches booked transactions for every account of a connection. The first sync asks for the longest history the bank gives. */
export async function syncConnection(db: Db, id: number, options: {fullHistory?:boolean} = {}): Promise<{ inserted: number; updated: number; warnings: string[] }> {
  const c = config(db);
  const conn = db.prepare('SELECT bank, country, status, valid_until AS validUntil FROM connections WHERE id = ?').get(id) as { bank: string; country: string; status: string; validUntil: string | null } | undefined;
  if (!conn) throw new UserError(`No connection ${id}`);
  if (conn.status === 'active' && conn.validUntil && Date.parse(conn.validUntil) < Date.now()) {
    db.prepare(`UPDATE connections SET status = 'expired' WHERE id = ?`).run(id);
    conn.status = 'expired';
  }
  if (conn.status !== 'active') throw new UserError('This connection is not active. Connect the bank again to renew access.');

  const accounts = db.prepare('SELECT id, external_uid AS uid, synced_to AS syncedTo, currency FROM accounts WHERE connection_id = ?')
    .all(id) as { id: number; uid: string; syncedTo: string | null; currency: string }[];
  let inserted = 0, updated = 0;
  const warnings: string[] = [];
  try {
    if (!accounts.length) throw new UserError(`No accounts came back. Enable Banking only shares accounts linked to your application, under the same country. Keel connected to ${conn.bank} in ${new Intl.DisplayNames(['en'], { type: 'region' }).of(conn.country)}. Compare that with "Linked accounts" at enablebanking.com/cp/applications. Not listed there: link it, then sign in again. Listed under another country: pick that country under "Bank account" below and connect.`);
    for (const a of accounts) {
      const q = new URLSearchParams({ transaction_status: 'BOOK' });
      if (a.syncedTo && !options.fullHistory) q.set('date_from', addDays(a.syncedTo, -RESYNC_OVERLAP_DAYS));
      else q.set('strategy', 'longest');
      const rows: ImportRow[] = [];
      const cursors = new Set<string>();
      let complete = false;
      for (let page = 0; page < MAX_PAGES; page++) {
        const r = await call<{ transactions?: EbTransaction[]; continuation_key?: string | null }>(c, 'GET', `/accounts/${encodeURIComponent(a.uid)}/transactions?${q}`);
        for (const t of r.transactions ?? []) {
          const row = toRow(t, a.currency);
          if (row) rows.push(row);
        }
        if (!r.continuation_key) { complete = true; break; }
        if (cursors.has(r.continuation_key)) throw new UserError('The bank repeated a transaction page. Sync stopped without importing this account.');
        cursors.add(r.continuation_key);
        q.set('continuation_key', r.continuation_key);
      }
      if (!complete) throw new UserError('Transaction history exceeded the page limit. Sync stopped without importing this account.');
      const imported = importRows(db, a.id, rows);
      inserted += imported.inserted; updated += imported.updated;
      try {
        const details = await call<Record<string, unknown>>(c, 'GET', `/accounts/${encodeURIComponent(a.uid)}/details`);
        const retained = Object.fromEntries(['account_id', 'all_account_ids', 'cash_account_type', 'product', 'currency', 'credit_limit']
          .filter(k => details[k] !== undefined && details[k] !== null).map(k => [k, details[k]]));
        db.prepare('UPDATE accounts SET bank_details=? WHERE id=?').run(JSON.stringify(retained), a.id);
      } catch (e) {
        if (e instanceof EbError && /SESSION|AUTHORIZATION/.test(e.code ?? '')) throw e;
        warnings.push(`Account ${a.id}: account details unavailable (${(e as Error).message}).`);
      }
      try {
        const balances = (await call<{ balances: BankBalance[] }>(c, 'GET', `/accounts/${encodeURIComponent(a.uid)}/balances`)).balances;
        if (!Array.isArray(balances) || !balances.length) throw new UserError('The bank returned no balances.');
        const fetchedAt = new Date().toISOString();
        // Validate everything before writing an observation or replacing the current balance.
        const parsed = balances.map(b => ({ b, amount: parseAmount(b.balance_amount.amount, '.', b.balance_amount.currency) }));
        // An account in several currencies (PayPal) has a balance in each: keep to the account's own.
        // shortcut: the other currencies' balances are only stored as observations, not in net worth; add them once accounts can hold several.
        const own = balances.filter((b) => b.balance_amount.currency === a.currency);
        const usable = own.length ? own : balances;
        const chosen = [...usable].sort((a,b) => {
          const rank = (b: BankBalance) => { const i = BALANCE_PREFERENCE.indexOf(b.balance_type ?? ''); return i < 0 ? 99 : i; };
          return rank(a)-rank(b);
        })[0]!;
        const bal = pickBalance(usable)!;
        db.transaction(() => {
          for (const {b, amount} of parsed) db.prepare(`INSERT INTO balance_observations(account_id,balance_type,amount_minor,currency,reference_at,fetched_at) VALUES(?,?,?,?,?,?)`)
            .run(a.id, b.balance_type ?? 'UNKNOWN', amount, b.balance_amount.currency, b.last_change_date_time ?? b.reference_date ?? null, fetchedAt);
          db.prepare(`UPDATE accounts SET balance_minor=?,balance_currency=?,balance_at=?,balance_type=?,balance_fetched_at=?,balance_error=NULL WHERE id=?`)
            .run(bal.amount, bal.currency, chosen.last_change_date_time ?? chosen.reference_date ?? null, chosen.balance_type ?? 'UNKNOWN', fetchedAt, a.id);
          db.prepare(`UPDATE accounts SET currency = ? WHERE id = ? AND currency = 'XXX'`).run(bal.currency, a.id); // XXX: the bank names no single currency
        })();
      } catch (e) {
        if (e instanceof EbError && /SESSION|AUTHORIZATION/.test(e.code ?? '')) throw e;
        db.prepare('UPDATE accounts SET balance_error=? WHERE id=?').run((e as Error).message, a.id);
        warnings.push(`Account ${a.id}: balance not updated (${(e as Error).message}).`);
      }
      const latest = rows.reduce((m, r) => (r.date > m ? r.date : m), a.syncedTo ?? '');
      if (latest) db.prepare('UPDATE accounts SET synced_to = ? WHERE id = ?').run(latest, a.id);
    }
    // The bank's part is done: say so before the rates, which can take long, so nobody waits for them.
    const done = () => db.prepare(`UPDATE connections SET last_synced_at = datetime('now'), last_error = ? WHERE id = ?`).run(warnings.join(' ') || null, id);
    done();
    const fx = await refreshFxAndPair(db); // transfers to an account in another currency, e.g. DKK out of Lunar, EUR into Trade Republic
    if (fx.fxError) { warnings.push(fx.fxError); done(); }
  } catch (e) {
    const gone = e instanceof EbError && /SESSION|AUTHORIZATION/.test(e.code ?? '');
    db.prepare(`UPDATE connections SET last_error = ?, status = CASE WHEN ? THEN 'expired' ELSE status END WHERE id = ?`)
      .run((e as Error).message, gone ? 1 : 0, id);
    throw e;
  }
  return { inserted, updated, warnings };
}

export function listConnections(db: Db) {
  const conns = db.prepare(`SELECT id, bank, country, status, valid_until AS validUntil, last_synced_at AS lastSyncedAt, last_error AS lastError
    FROM connections WHERE status != 'pending' ORDER BY id DESC`).all() as { id: number }[];
  const accounts = db.prepare('SELECT id, name, currency, kind FROM accounts WHERE connection_id = ? ORDER BY name');
  return conns.map((c) => ({ ...c, accounts: accounts.all(c.id) }));
}

/** Ends the bank access. The accounts and their history stay; connecting the same bank again re-links them. */
export async function removeConnection(db: Db, id: number): Promise<void> {
  const conn = db.prepare('SELECT session_id AS sessionId FROM connections WHERE id = ?').get(id) as { sessionId: string | null } | undefined;
  if (!conn) throw new UserError(`No connection ${id}`);
  if (conn.sessionId) await call(config(db), 'DELETE', `/sessions/${encodeURIComponent(conn.sessionId)}`).catch(() => {}); // already gone at the bank is fine
  db.prepare('DELETE FROM connections WHERE id = ?').run(id);
}

// Brokers, crypto exchanges and wallets connected with a read-only API key or a public address. Each provider reports
// its accounts: cash, the trades it can list, and what is held now. Keel stores the trades, corrects each position to
// the count the provider reports (so a short history or a wallet without one still adds up), and keeps the values.
// Keys live inside the encrypted database and are only shown by their last four characters.
import { randomBytes } from 'node:crypto';
import type { Db } from '../core/db.ts';
import { createAccount } from '../core/ledger.ts';
import { BALANCE_REF, importTrades, type TradeRow } from '../core/holdings.ts';
import { minorDigits } from '../core/money.ts';
import { UserError } from './enablebanking.ts';
import { refreshFx } from './fx.ts';
import { PROVIDERS } from './providers.ts';

export interface Holding {
  asset: string; // ISIN, ticker or coin symbol: the same key the trades use
  name: string;
  quantity: string; // exact decimal, as the provider reports it
  value: number | null; // minor units in the account's currency
  price?: string | null;
}
export interface LinkedAccount {
  ref: string; // the provider's id for the account, stable across syncs
  name: string;
  currency: string;
  cash: number | null; // minor units; null for a wallet, which holds no cash
  trades: TradeRow[]; // what the provider's history gives; may be empty
  holdings: Holding[];
}
export interface Ctx {
  http: typeof fetch;
  wait: (ms: number) => Promise<void>; // to stay under rate limits
  known: (ref: string) => boolean; // a trade with this ref is stored already: history can stop paging
  currency: string; // what to value crypto in
}
export interface Field { key: string; label: string; secret?: boolean; multiline?: boolean; optional?: boolean }
export interface Provider {
  label: string;
  group: 'broker' | 'crypto' | 'wallet';
  fields: Field[];
  help: string; // where to create the key, and which permission to give it
  fetch: (creds: Record<string, string>, ctx: Ctx) => Promise<LinkedAccount[]>;
}

interface Link { id: string; provider: string; creds: Record<string, string>; currency: string; lastSyncedAt: string | null; lastError: string | null }

const NANO = 1_000_000_000n;

/** Billionths of a unit from an exact decimal string, without floating point. */
export function decimalToNano(text: string): number {
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(text.trim());
  if (!m || (!m[2] && !m[3])) throw new Error(`Not a quantity: "${text}"`);
  const n = BigInt(m[2] || '0') * NANO + BigInt((m[3] ?? '').padEnd(9, '0').slice(0, 9) || '0');
  return Number(m[1] ? -n : n);
}

/** Minor units of quantity × price in a currency. */
export const valueOf = (quantity: string, price: number, currency: string) => Math.round(Number(quantity) * price * 10 ** minorDigits(currency));

/** A JSON answer, or a message a person can act on. */
export async function getJson<T>(ctx: Ctx, who: string, url: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await ctx.http(url, { ...init, signal: AbortSignal.timeout(60_000) });
  } catch (e) {
    throw new UserError(`${who} could not be reached: ${(e as Error).message}`);
  }
  const data = await res.json().catch(() => null) as Record<string, unknown> | null;
  if (res.status === 401 || res.status === 403) throw new UserError(`${who} did not accept the key (HTTP ${res.status}). Check it and that it has the read permissions listed.`);
  if (res.status === 429) throw new UserError(`${who} asks Keel to slow down; the next sync tries again.`);
  if (!res.ok) {
    const msg = data && (data.message ?? data.msg ?? data.error ?? (data.errors as { message?: string }[] | undefined)?.[0]?.message);
    throw new UserError(`${who}: ${typeof msg === 'string' ? msg : `HTTP ${res.status}`}`);
  }
  return data as T;
}

const KEY = 'linked_accounts';
const read = (db: Db): Link[] => JSON.parse((db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined)?.value ?? '[]') as Link[];
const write = (db: Db, links: Link[]) =>
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(links));
const hashPrefix = (l: Pick<Link, 'provider' | 'id'>) => `${l.provider}\u001f${l.id}\u001f`;
const mask = (v: string) => (v.length > 4 ? `…${v.slice(-4)}` : '…');

/** Connected providers with their keys masked, the accounts they feed, and the providers that can be added. */
export function linkedStatus(db: Db) {
  const accounts = db.prepare(`SELECT id, name, external_hash AS hash FROM accounts WHERE external_hash IS NOT NULL ORDER BY name`).all() as { id: number; name: string; hash: string }[];
  return {
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({ id, label: p.label, group: p.group, fields: p.fields, help: p.help })),
    links: read(db).map((l) => {
      const p = PROVIDERS[l.provider];
      return {
        id: l.id, provider: l.provider, label: p?.label ?? l.provider, currency: l.currency, lastSyncedAt: l.lastSyncedAt, lastError: l.lastError,
        shown: (p?.fields ?? []).filter((f) => l.creds[f.key]).map((f) => ({ label: f.label, value: f.secret ? mask(l.creds[f.key]!) : l.creds[f.key]! })),
        accounts: accounts.filter((a) => a.hash.startsWith(hashPrefix(l))).map(({ id, name }) => ({ id, name })),
      };
    }),
  };
}

const defaultCtx = (db: Db, currency: string): Ctx => ({
  http: fetch,
  wait: (ms) => new Promise((ok) => setTimeout(ok, ms)),
  known: (ref) => !!db.prepare('SELECT 1 FROM trades WHERE fingerprint = ?').get(`ref\u001f${ref}`),
  currency,
});

/** The provider's fields from what was entered. A secret left empty keeps the stored one, which the UI never sees. */
function readCreds(p: Provider, input: Record<string, string>, stored: Record<string, string> = {}) {
  const creds: Record<string, string> = {};
  for (const f of p.fields) {
    const v = (input[f.key] ?? '').trim() || (f.secret ? stored[f.key] ?? '' : '');
    if (!v && !f.optional) throw new UserError(`${p.label} needs the ${f.label.toLowerCase()}.`);
    if (v) creds[f.key] = v;
  }
  return creds;
}

/** Checks the key by syncing once; only a key that works is kept. */
export async function addLinked(db: Db, input: { provider: string; creds: Record<string, string>; currency?: string }, ctx?: Partial<Ctx>) {
  const p = PROVIDERS[input.provider];
  if (!p) throw new UserError(`Unknown provider "${input.provider}".`);
  const creds = readCreds(p, input.creds);
  const currency = (input.currency ?? 'EUR').toUpperCase();
  minorDigits(currency); // validates the code
  const link: Link = { id: randomBytes(6).toString('hex'), provider: input.provider, creds, currency, lastSyncedAt: null, lastError: null };
  const result = await run(db, link, ctx);
  write(db, [...read(db), { ...link, lastSyncedAt: new Date().toISOString() }]);
  return result;
}

/** Changes the key or addresses of a connection. They are tested by syncing once; if that fails, the old ones stay. */
export async function updateLinked(db: Db, id: string, input: Record<string, string>, ctx?: Partial<Ctx>) {
  const link = read(db).find((l) => l.id === id);
  const p = link && PROVIDERS[link.provider];
  if (!link || !p) throw new UserError('No such connection.');
  const creds = readCreds(p, input, link.creds);
  const result = await run(db, { ...link, creds }, ctx);
  write(db, read(db).map((l) => (l.id === id ? { ...l, creds, lastSyncedAt: new Date().toISOString(), lastError: null } : l)));
  return result;
}

export async function syncLinked(db: Db, id: string, ctx?: Partial<Ctx>) {
  const link = read(db).find((l) => l.id === id);
  if (!link) throw new UserError('No such connection.');
  const save = (patch: Partial<Link>) => write(db, read(db).map((l) => (l.id === id ? { ...l, ...patch } : l)));
  try {
    const r = await run(db, link, ctx);
    save({ lastSyncedAt: new Date().toISOString(), lastError: null });
    return r;
  } catch (e) {
    save({ lastError: (e as Error).message });
    throw e;
  }
}

export const linkedIds = (db: Db) => read(db).map((l) => ({ id: l.id, label: PROVIDERS[l.provider]?.label ?? l.provider }));

/** Forgets the key. Accounts, trades and values stay, like Parqet's. */
export function removeLinked(db: Db, id: string): void {
  write(db, read(db).filter((l) => l.id !== id));
}

async function run(db: Db, link: Link, ctx: Partial<Ctx> = {}) {
  const p = PROVIDERS[link.provider];
  if (!p) throw new UserError(`Unknown provider "${link.provider}".`);
  const accounts = await p.fetch(link.creds, { ...defaultCtx(db, link.currency), ...ctx });
  const r = applyAccounts(db, link, p.label, accounts);
  await refreshFx(db).catch(() => {}); // values in another currency than your bank accounts are shown converted
  return r;
}

/** Stores what a provider reported. Exported for tests. */
export function applyAccounts(db: Db, link: Pick<Link, 'provider' | 'id'>, label: string, accounts: LinkedAccount[]) {
  const source = `linked:${link.id}`;
  const now = new Date().toISOString();
  return db.transaction(() => {
    let inserted = 0, corrected = 0;
    const values = new Map<string, { value: number; price: string | null }>();
    for (const a of accounts) {
      const accountId = accountFor(db, `${hashPrefix(link)}${a.ref}`, `${label} ${a.name}`.trim(), a.currency);
      inserted += importTrades(db, accountId, a.trades).inserted;

      // Correct each position to the count the provider holds: history it does not list, wallets, staking, splits.
      const held = new Map((db.prepare(`SELECT isin, sum(CASE WHEN type IN ('buy', 'transfer_in') THEN shares_nano WHEN type IN ('sell', 'transfer_out') THEN -shares_nano ELSE 0 END) AS n
        FROM trades WHERE account_id = ? GROUP BY isin`).all(accountId) as { isin: string; n: number }[]).map((r) => [r.isin, r.n]));
      const target = new Map(a.holdings.map((h) => [h.asset, h]));
      const fixes: TradeRow[] = [];
      for (const asset of new Set([...held.keys(), ...target.keys()])) {
        const h = target.get(asset);
        const want = h ? decimalToNano(h.quantity) : 0;
        if (!Number.isSafeInteger(want)) continue; // shortcut: past 9 million units in billionths a count is inexact; such tokens are not corrected
        const diff = want - Math.max(0, held.get(asset) ?? 0);
        if (diff === 0) continue;
        // Shares that arrive without a known purchase are taken in at today's value, so they show no made-up gain.
        const cost = diff > 0 && h?.value ? Math.round((h.value * diff) / want) : 0;
        fixes.push({ occurredAt: now, type: diff > 0 ? 'transfer_in' : 'transfer_out', isin: asset, name: h?.name ?? '', sharesNano: Math.abs(diff), amount: -cost, fees: 0, taxes: 0, currency: a.currency, ref: `${BALANCE_REF}${accountId}:${asset}:${now}` });
      }
      corrected += importTrades(db, accountId, fixes).inserted;

      for (const h of a.holdings) {
        if (h.value === null) continue;
        const k = `${h.asset}|${a.currency}`;
        values.set(k, { value: (values.get(k)?.value ?? 0) + h.value, price: h.price ?? null });
      }
      if (a.cash !== null)
        db.prepare(`UPDATE accounts SET balance_minor = ?, balance_currency = ?, balance_at = ?, balance_type = 'provider', balance_fetched_at = ?, balance_error = NULL WHERE id = ?`)
          .run(a.cash, a.currency, now.slice(0, 10), now, accountId);
    }
    db.prepare('DELETE FROM market_values WHERE source = ?').run(source);
    const ins = db.prepare(`INSERT INTO market_values (asset, currency, value_minor, price, quoted_at, source) VALUES (?, ?, ?, ?, ?, ?)`);
    for (const [k, v] of values) {
      const [asset, currency] = k.split('|') as [string, string];
      ins.run(asset, currency, v.value, v.price, now, source);
    }
    return { accounts: accounts.length, inserted, corrected };
  })();
}

function accountFor(db: Db, hash: string, base: string, currency: string): number {
  const known = db.prepare('SELECT id FROM accounts WHERE external_hash = ?').get(hash) as { id: number } | undefined;
  if (known) return known.id;
  let name = base;
  for (let n = 2; db.prepare('SELECT 1 FROM accounts WHERE name = ?').get(name); n++) name = `${base} ${n}`;
  const id = createAccount(db, { name, currency, kind: 'broker' });
  db.prepare('UPDATE accounts SET external_hash = ? WHERE id = ?').run(hash, id);
  return id;
}

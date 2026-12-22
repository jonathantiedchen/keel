// Parqet Connect: trades and current values for portfolios Parqet syncs (Trade Republic via its official Autosync).
// OAuth 2 with PKCE and only the read scope; tokens live inside the encrypted database.
import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../core/db.ts';
import { createAccount } from '../core/ledger.ts';
import { importTrades, type TradeRow, type TradeType } from '../core/holdings.ts';
import { minorDigits } from '../core/money.ts';
import { UserError } from './enablebanking.ts';
import { refreshFx } from './fx.ts';

const apiBase = () => process.env.KEEL_PARQET_API ?? 'https://connect.parqet.com';
const STATE_TTL_MS = 30 * 60_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 500;

export const defaultParqetRedirect = () => `http://localhost:${process.env.KEEL_PORT ?? 4319}/parqet/callback`;

type Asset = { assetIdentifierType?: string; type?: string; isin?: string; symbol?: string; name?: string; holding_id?: string; identifier?: string };
interface Activity {
  id: string; type: string; datetime: string; holdingId: string; holdingAssetType: string; asset: Asset;
  shares?: number; price?: number; amount?: number; fee?: number; tax?: number; currency: string; description?: string;
}
interface PerfHolding {
  id: string; asset: Asset; currency: string;
  quote?: { price: number; datetime: string } | null;
  performance?: { valuation?: { atIntervalStart?: number; atIntervalEnd: number }; unrealizedGains?: { inInterval?: { gainGross?: number } } };
}
interface Tokens { access: string; refresh: string | null; expiresAt: number }

const get = (db: Db, key: string) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value;
const put = (db: Db, key: string, value: string) =>
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);
const drop = (db: Db, key: string) => db.prepare('DELETE FROM settings WHERE key = ?').run(key);

export function parqetStatus(db: Db) {
  const accounts = db.prepare(`SELECT a.id, a.name, (SELECT count(*) FROM trades t WHERE t.account_id = a.id) AS trades
    FROM accounts a WHERE a.external_hash LIKE 'parqet' || char(31) || '%' ORDER BY a.name`).all();
  return {
    clientId: get(db, 'parqet_client_id') ?? null,
    redirectUrl: get(db, 'parqet_redirect_url') ?? defaultParqetRedirect(),
    connected: !!get(db, 'parqet_tokens'),
    lastSyncedAt: get(db, 'parqet_last_sync') ?? null,
    lastError: get(db, 'parqet_last_error') ?? null,
    accounts,
  };
}

export function saveParqetConfig(db: Db, c: { clientId: string; redirectUrl: string }): void {
  db.transaction(() => {
    if (c.clientId !== get(db, 'parqet_client_id')) drop(db, 'parqet_tokens'); // they belong to the old integration
    put(db, 'parqet_client_id', c.clientId); put(db, 'parqet_redirect_url', c.redirectUrl);
  })();
}

/** Starts the Parqet sign-in: returns the URL to open. */
export function startParqet(db: Db): { url: string } {
  const clientId = get(db, 'parqet_client_id');
  if (!clientId) throw new UserError('Enter the client ID of your Parqet integration first.');
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  put(db, 'parqet_pending', JSON.stringify({ state, verifier, at: Date.now() }));
  const q = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: parqetStatus(db).redirectUrl, scope: 'portfolio:read', state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  });
  return { url: `${apiBase()}/oauth2/authorize?${q}` };
}

async function tokenRequest(db: Db, form: Record<string, string>): Promise<void> {
  const res = await fetch(`${apiBase()}/oauth2/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form), signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) throw new UserError(`Parqet refused the sign-in: ${data.error_description ?? data.error ?? `HTTP ${res.status}`}`);
  const previous = get(db, 'parqet_tokens');
  const tokens: Tokens = {
    access: data.access_token,
    refresh: data.refresh_token ?? (previous ? (JSON.parse(previous) as Tokens).refresh : null), // a refresh may not return a new one
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  put(db, 'parqet_tokens', JSON.stringify(tokens));
}

/** Finishes the sign-in from the redirect's query, then runs the first sync. */
export async function completeParqet(db: Db, params: URLSearchParams): Promise<{ inserted: number; portfolios: number; syncError?: string }> {
  const pending = get(db, 'parqet_pending');
  const p = pending ? JSON.parse(pending) as { state: string; verifier: string; at: number } : null;
  if (!p || p.state !== params.get('state')) throw new UserError('This Parqet sign-in link is unknown or was already used. Connect Parqet again.');
  drop(db, 'parqet_pending');
  if (Date.now() - p.at > STATE_TTL_MS) throw new UserError('The Parqet sign-in took longer than 30 minutes. Connect again.');
  const error = params.get('error');
  if (error) throw new UserError(`The Parqet sign-in did not finish: ${params.get('error_description') ?? error}`);
  const code = params.get('code');
  if (!code) throw new UserError('Parqet sent no authorisation code back.');
  const s = parqetStatus(db);
  await tokenRequest(db, { grant_type: 'authorization_code', code, redirect_uri: s.redirectUrl, client_id: s.clientId!, code_verifier: p.verifier });
  try {
    return await syncParqet(db);
  } catch (e) {
    return { inserted: 0, portfolios: 0, syncError: (e as Error).message };
  }
}

async function accessToken(db: Db): Promise<string> {
  const raw = get(db, 'parqet_tokens');
  if (!raw) throw new UserError('Parqet is not connected.');
  const t = JSON.parse(raw) as Tokens;
  if (t.expiresAt - 60_000 > Date.now()) return t.access;
  if (!t.refresh) throw new UserError('Parqet access has expired. Connect Parqet again.');
  await tokenRequest(db, { grant_type: 'refresh_token', refresh_token: t.refresh, client_id: get(db, 'parqet_client_id')! });
  return (JSON.parse(get(db, 'parqet_tokens')!) as Tokens).access;
}

async function call<T>(db: Db, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(apiBase() + path, {
    method,
    headers: { Authorization: `Bearer ${await accessToken(db)}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const data = await res.json().catch(() => ({})) as { message?: string };
  if (res.status === 401) throw new UserError('Parqet no longer accepts Keel\'s access. Connect Parqet again.');
  if (!res.ok) throw new UserError(`Parqet: ${data.message ?? `HTTP ${res.status}`}`);
  return data as T;
}

/** The key a holding is stored under: ISIN, crypto symbol, or Parqet's holding id for anything else (gold, custom). */
const assetKey = (a: Asset, holdingId: string) => a.isin ?? a.symbol ?? `parqet:${holdingId}`;

const TYPE: Record<string, TradeType | null> = {
  buy: 'buy', sell: 'sell', dividend: 'dividend', transfer_in: 'transfer_in', transfer_out: 'transfer_out', fees_taxes: 'other',
  interest: null, deposit: null, withdrawal: null, // cash: the bank sync has it
};

/**
 * Maps a Parqet activity to a trade. shortcut: assumes `amount` is gross (shares × price) with fee and tax separate, as in
 * Parqet's own CSV format; buy cost adds the fee, sale proceeds subtract fee and tax. Check against a real sync.
 */
export function toTrade(a: Activity, names: Map<string, string>): TradeRow | null {
  const type = TYPE[a.type];
  if (!type || a.holdingAssetType === 'cash') return null;
  const scale = 10 ** minorDigits(a.currency);
  const m = (n: number | undefined) => Math.abs(Math.round((n ?? 0) * scale));
  const gross = m(a.amount), fees = m(a.fee), taxes = m(a.tax);
  const amount = type === 'buy' ? -(gross + fees)
    : type === 'sell' ? gross - fees - taxes
    : type === 'transfer_in' || type === 'other' ? -gross
    : gross;
  return {
    occurredAt: a.datetime, type, isin: assetKey(a.asset, a.holdingId),
    name: names.get(a.holdingId) ?? a.asset.name ?? a.description ?? '',
    sharesNano: Math.abs(Math.round((a.shares ?? 0) * 1e9)), amount, fees, taxes, currency: a.currency, ref: `parqet:${a.id}`,
  };
}

function portfolioAccount(db: Db, p: { id: string; name: string; currency: string }): number {
  const hash = `parqet\u001f${p.id}`;
  const known = db.prepare('SELECT id FROM accounts WHERE external_hash = ?').get(hash) as { id: number } | undefined;
  if (known) return known.id;
  const base = `Parqet ${p.name}`.trim();
  let name = base;
  for (let n = 2; db.prepare('SELECT 1 FROM accounts WHERE name = ?').get(name); n++) name = `${base} ${n}`;
  const id = createAccount(db, { name, currency: p.currency, kind: 'broker' });
  db.prepare('UPDATE accounts SET external_hash = ? WHERE id = ?').run(hash, id);
  return id;
}

/** Pulls every portfolio's activities (new ones only end up stored) and the current value of each holding. */
export async function syncParqet(db: Db): Promise<{ inserted: number; portfolios: number }> {
  try {
    const { items: portfolios } = await call<{ items: { id: string; name: string; currency: string }[] }>(db, 'GET', '/portfolios');
    let inserted = 0;
    const values = new Map<string, { value: number; price: string | null; at: string | null; dayStart: number | null; dayGain: number | null }>();
    for (const p of portfolios) {
      const accountId = portfolioAccount(db, p);
      const perf = await call<{ holdings?: PerfHolding[] }>(db, 'POST', '/performance', { portfolioIds: [p.id] });
      const names = new Map<string, string>();
      for (const h of perf.holdings ?? []) {
        if (h.asset.name) names.set(h.id, h.asset.name);
        const end = h.performance?.valuation?.atIntervalEnd;
        if (end === undefined || h.asset.type === 'cash') continue;
        const k = `${assetKey(h.asset, h.id)}|${h.currency}`;
        const prev = values.get(k);
        values.set(k, {
          value: (prev?.value ?? 0) + Math.round(end * 10 ** minorDigits(h.currency)),
          price: h.quote ? String(h.quote.price) : null, at: h.quote?.datetime ?? null,
          dayStart: prev?.dayStart ?? null, dayGain: prev?.dayGain ?? null,
        });
      }
      // Same holdings over the last day: how the whole position's value moved, not just the price of one share.
      const day = await call<{ holdings?: PerfHolding[] }>(db, 'POST', '/performance', { portfolioIds: [p.id], interval: { type: 'relative', value: '1d' } });
      for (const h of day.holdings ?? []) {
        const v = values.get(`${assetKey(h.asset, h.id)}|${h.currency}`);
        const gain = h.performance?.unrealizedGains?.inInterval?.gainGross;
        if (!v || gain === undefined || h.asset.type === 'cash') continue;
        const f = 10 ** minorDigits(h.currency);
        v.dayGain = (v.dayGain ?? 0) + Math.round(gain * f);
        v.dayStart = (v.dayStart ?? 0) + Math.round((h.performance?.valuation?.atIntervalStart ?? 0) * f);
      }
      const rows: TradeRow[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < MAX_PAGES; page++) {
        const q = new URLSearchParams({ limit: String(PAGE_SIZE), ...(cursor ? { cursor } : {}) });
        const r: { activities: Activity[]; cursor: string | null } = await call(db, 'GET', `/portfolios/${encodeURIComponent(p.id)}/activities?${q}`);
        for (const a of r.activities) {
          const t = toTrade(a, names);
          if (t) rows.push(t);
        }
        cursor = r.cursor;
        if (!cursor || r.activities.length === 0) break;
      }
      inserted += importTrades(db, accountId, rows).inserted;
    }
    db.transaction(() => {
      db.prepare(`DELETE FROM market_values WHERE source = 'parqet'`).run();
      const ins = db.prepare(`INSERT OR REPLACE INTO market_values (asset, currency, value_minor, price, quoted_at, source, day_start_minor, day_gain_minor) VALUES (?, ?, ?, ?, ?, 'parqet', ?, ?)`);
      for (const [k, v] of values) {
        const [asset, currency] = k.split('|') as [string, string];
        ins.run(asset, currency, v.value, v.price, v.at, v.dayStart, v.dayGain);
      }
      put(db, 'parqet_last_sync', new Date().toISOString());
      drop(db, 'parqet_last_error');
    })();
    await refreshFx(db).catch(() => {}); // trades in another currency than your bank accounts are shown converted
    return { inserted, portfolios: portfolios.length };
  } catch (e) {
    put(db, 'parqet_last_error', (e as Error).message);
    throw e;
  }
}

/** Forgets the tokens. Accounts, trades and values stay; connecting again continues where it left off. */
export function disconnectParqet(db: Db): void {
  db.transaction(() => { drop(db, 'parqet_tokens'); drop(db, 'parqet_pending'); })();
}

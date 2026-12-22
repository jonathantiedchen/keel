// The brokers, exchanges and wallets Keel can connect to, each with read-only access. What each one reports is turned
// into LinkedAccounts; linked.ts stores them.
import { createHash, createHmac, createPrivateKey, randomBytes, randomUUID, sign } from 'node:crypto';
import { sharesToDecimal, type TradeRow } from '../core/holdings.ts';
import { minorDigits } from '../core/money.ts';
import { UserError } from './enablebanking.ts';
import { decimalToNano, getJson, valueOf, type Ctx, type Holding, type LinkedAccount, type Provider } from './linked.ts';

const minor = (n: number, currency: string) => Math.round(n * 10 ** minorDigits(currency));
const qty = (n: number) => n.toFixed(9); // floats from JSON as exact decimals ("1e-7" is not a quantity)

const FIAT = new Set(['EUR', 'USD', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY', 'PLN', 'SEK', 'NOK', 'DKK', 'CZK', 'HUF', 'RON', 'BGN', 'TRY']);

/** Coinbase's public spot price for any coin, in the currency asked; null if it has none. */
async function spot(ctx: Ctx, symbol: string): Promise<number | null> {
  try {
    const r = await getJson<{ data: { amount: string } }>(ctx, 'Coinbase prices', `https://api.coinbase.com/v2/prices/${encodeURIComponent(symbol)}-${ctx.currency}/spot`);
    const p = Number(r.data.amount);
    return Number.isFinite(p) ? p : null;
  } catch { return null; }
}

/**
 * An exchange account from its balances (billionths per symbol): fiat in the valuation currency is cash, coins are
 * valued at the spot price. shortcut: fiat in other currencies is left out; add it as cash once accounts hold several.
 */
async function exchangeAccount(ctx: Ctx, ref: string, name: string, balances: Map<string, number>, withCash = true): Promise<LinkedAccount> {
  const holdings: Holding[] = [];
  let cash = 0;
  for (const [symbol, nano] of balances) {
    if (nano <= 0) continue;
    if (symbol === ctx.currency) { cash += Math.round((nano / 1e9) * 10 ** minorDigits(ctx.currency)); continue; }
    if (FIAT.has(symbol)) continue;
    const quantity = sharesToDecimal(nano);
    const price = await spot(ctx, symbol);
    holdings.push({ asset: symbol, name: symbol, quantity, value: price === null ? null : valueOf(quantity, price, ctx.currency), price: price === null ? null : String(price) });
  }
  return { ref, name, currency: ctx.currency, cash: withCash ? cash : null, trades: [], holdings };
}

const add = (m: Map<string, number>, symbol: string, amount: string | number) =>
  m.set(symbol, (m.get(symbol) ?? 0) + decimalToNano(typeof amount === 'number' ? qty(amount) : amount));

// ---- Trading 212 ----

interface T212Instrument { ticker: string; isin?: string; name?: string; currency?: string }
interface T212Page<T> { items: T[]; nextPagePath: string | null }
const T212_PAGES = 100; // 50 each: 5,000 orders on the first sync, then only what is new

async function trading212(creds: Record<string, string>, ctx: Ctx): Promise<LinkedAccount[]> {
  const base = 'https://live.trading212.com';
  const headers = { Authorization: `Basic ${Buffer.from(`${creds.apiKey}:${creds.apiSecret}`).toString('base64')}` };
  const get = <T>(path: string) => getJson<T>(ctx, 'Trading 212', base + path, { headers });

  const summary = await get<{ id: number; currency: string; cash: { availableToTrade?: number; inPies?: number; reservedForOrders?: number } }>('/api/v0/equity/account/summary');
  const cur = summary.currency;
  await ctx.wait(1100);
  const raw = await get<unknown>('/api/v0/equity/positions');
  const positions = (Array.isArray(raw) ? raw : (raw as { items?: unknown[] }).items ?? []) as {
    instrument: T212Instrument; quantity: number; currentPrice?: number; walletImpact?: { currency: string; currentValue: number };
  }[];
  const holdings: Holding[] = positions.map((p) => ({
    asset: p.instrument.isin || p.instrument.ticker, name: p.instrument.name ?? p.instrument.ticker, quantity: qty(p.quantity),
    value: p.walletImpact ? minor(p.walletImpact.currentValue, p.walletImpact.currency) : null, price: p.currentPrice === undefined ? null : String(p.currentPrice),
  }));

  // History, newest first: stop at the first page that holds a trade Keel has already (20 requests a minute).
  async function history<T>(path: string, toTrade: (item: T) => TradeRow | null): Promise<TradeRow[]> {
    const rows: TradeRow[] = [];
    let next: string | null = path;
    for (let page = 0; next && page < T212_PAGES; page++) {
      await ctx.wait(3100);
      const r: T212Page<T> = await get<T212Page<T>>(next);
      const mapped = r.items.map(toTrade).filter((t): t is TradeRow => !!t);
      rows.push(...mapped);
      if (mapped.some((t) => ctx.known(t.ref!))) break;
      next = r.nextPagePath;
    }
    return rows;
  }
  const orders = await history<{ order: { id: number; side: 'BUY' | 'SELL'; ticker: string; instrument?: T212Instrument }; fill?: { id: number; filledAt: string; quantity: number; type: string; walletImpact?: { currency: string; netValue: number; taxes?: { quantity: number }[] } } }>(
    '/api/v0/equity/history/orders?limit=50', ({ order, fill }) => {
      // Splits and transfers are left to the position correction: the count Trading 212 holds is the truth.
      if (!fill || fill.type !== 'TRADE' || !fill.walletImpact) return null;
      const c = fill.walletImpact.currency;
      const fees = (fill.walletImpact.taxes ?? []).reduce((n, t) => n + Math.abs(minor(t.quantity, c)), 0);
      // shortcut: netValue is taken as the money that moved, fees included; check against a statement.
      const gross = Math.abs(minor(fill.walletImpact.netValue, c));
      return {
        occurredAt: fill.filledAt, type: order.side === 'BUY' ? 'buy' : 'sell', isin: order.instrument?.isin || order.ticker, name: order.instrument?.name ?? '',
        sharesNano: decimalToNano(qty(Math.abs(fill.quantity))), amount: order.side === 'BUY' ? -gross : gross, fees, taxes: 0, currency: c, ref: `t212:${order.id}:${fill.id}`,
      };
    });
  const dividends = await history<{ reference: string; ticker: string; instrument?: T212Instrument; quantity: number; paidOn: string; amount: number; currency: string }>(
    '/api/v0/equity/history/dividends?limit=50', (d) => ({
      occurredAt: d.paidOn, type: 'dividend', isin: d.instrument?.isin || d.ticker, name: d.instrument?.name ?? '', sharesNano: decimalToNano(qty(Math.abs(d.quantity))),
      amount: Math.abs(minor(d.amount, d.currency)), fees: 0, taxes: 0, currency: d.currency, ref: `t212:div:${d.reference}`,
    }));
  const c = summary.cash;
  return [{
    ref: String(summary.id), name: '', currency: cur, cash: minor((c.availableToTrade ?? 0) + (c.inPies ?? 0) + (c.reservedForOrders ?? 0), cur),
    trades: [...orders, ...dividends], holdings,
  }];
}

// ---- eToro ----

interface EtoroPosition { positionID: number; instrumentID: number; isBuy: boolean; openRate: number; units: number; amount: number; leverage: number; openConversionRate?: number; openDateTime: string }

async function etoro(creds: Record<string, string>, ctx: Ctx): Promise<LinkedAccount[]> {
  const base = 'https://public-api.etoro.com';
  const get = <T>(path: string) => getJson<T>(ctx, 'eToro', base + path, { headers: { 'x-api-key': creds.apiKey!, 'x-user-key': creds.userKey!, 'x-request-id': randomUUID() } });
  const { clientPortfolio: p } = await get<{ clientPortfolio: { positions?: EtoroPosition[]; credit?: number; mirrors?: { positions?: EtoroPosition[] }[] } }>('/api/v1/trading/info/portfolio');
  const positions = [...(p.positions ?? []), ...(p.mirrors ?? []).flatMap((m) => m.positions ?? [])];
  const ids = [...new Set(positions.map((x) => x.instrumentID))];
  const names = new Map<number, { symbol: string; name: string }>();
  const bids = new Map<number, number>();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100).join(',');
    const meta = await get<{ instrumentDisplayDatas?: { instrumentID: number; instrumentDisplayName: string; symbolFull: string }[] }>(`/api/v1/market-data/instruments?instrumentIds=${chunk}`);
    for (const m of meta.instrumentDisplayDatas ?? []) names.set(m.instrumentID, { symbol: m.symbolFull.toUpperCase(), name: m.instrumentDisplayName });
    const rates = await get<{ results?: { instrumentId: number; bid: number }[] }>(`/api/v2/market-data/rates?instrumentIds=${chunk}`).catch(() => ({ results: [] }));
    for (const r of rates.results ?? []) bids.set(r.instrumentId, r.bid);
  }
  // eToro accounts are kept in US dollars. What a position is worth: what went in plus how far the price moved.
  const worth = (x: EtoroPosition) => {
    const bid = bids.get(x.instrumentID);
    return bid === undefined ? x.amount : x.amount + (bid - x.openRate) * x.units * (x.isBuy ? 1 : -1) * (x.openConversionRate || 1);
  };
  const holdings = new Map<string, Holding>();
  const trades: TradeRow[] = [];
  let other = 0;
  for (const x of positions) {
    const n = names.get(x.instrumentID) ?? { symbol: `ETORO:${x.instrumentID}`, name: `Instrument ${x.instrumentID}` };
    // shortcut: short and leveraged positions (CFDs) count with what they are worth as cash, not as holdings.
    if (!x.isBuy || x.leverage !== 1) { other += worth(x); continue; }
    trades.push({ occurredAt: x.openDateTime, type: 'buy', isin: n.symbol, name: n.name, sharesNano: decimalToNano(qty(x.units)), amount: -minor(x.amount, 'USD'), fees: 0, taxes: 0, currency: 'USD', ref: `etoro:${x.positionID}` });
    const h = holdings.get(n.symbol) ?? { asset: n.symbol, name: n.name, quantity: '0', value: 0, price: bids.has(x.instrumentID) ? String(bids.get(x.instrumentID)) : null };
    h.quantity = sharesToDecimal(decimalToNano(h.quantity) + decimalToNano(qty(x.units)));
    h.value = (h.value ?? 0) + minor(worth(x), 'USD');
    holdings.set(n.symbol, h);
  }
  return [{ ref: 'portfolio', name: '', currency: 'USD', cash: minor((p.credit ?? 0) + other, 'USD'), trades, holdings: [...holdings.values()] }];
}

// ---- Crypto exchanges ----

// Kraken's names: legacy four-letter codes and suffixes for staked or earning balances (DOT.S, BTC.F, ETH2.S).
const KRAKEN: Record<string, string> = {
  XXBT: 'BTC', XBT: 'BTC', XETH: 'ETH', ETH2: 'ETH', XLTC: 'LTC', XXRP: 'XRP', XXLM: 'XLM', XXMR: 'XMR', XZEC: 'ZEC', XETC: 'ETC', XREP: 'REP', XMLN: 'MLN', XXDG: 'DOGE', XDG: 'DOGE',
  ZEUR: 'EUR', ZUSD: 'USD', ZGBP: 'GBP', ZCAD: 'CAD', ZJPY: 'JPY', ZAUD: 'AUD', ZCHF: 'CHF',
};
export const krakenSymbol = (asset: string) => { const s = asset.split('.')[0]!; return KRAKEN[s] ?? s; };

async function kraken(creds: Record<string, string>, ctx: Ctx): Promise<LinkedAccount[]> {
  const path = '/0/private/Balance';
  const nonce = String(Date.now() * 1000);
  const body = `nonce=${nonce}`;
  const signature = createHmac('sha512', Buffer.from(creds.apiSecret!, 'base64'))
    .update(Buffer.concat([Buffer.from(path), createHash('sha256').update(nonce + body).digest()])).digest('base64');
  const r = await getJson<{ error: string[]; result?: Record<string, string> }>(ctx, 'Kraken', `https://api.kraken.com${path}`, {
    method: 'POST', body, headers: { 'API-Key': creds.apiKey!, 'API-Sign': signature, 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  if (r.error?.length) throw new UserError(`Kraken: ${r.error.join(', ')}`);
  const balances = new Map<string, number>();
  for (const [asset, amount] of Object.entries(r.result ?? {})) add(balances, krakenSymbol(asset), amount);
  return [await exchangeAccount(ctx, 'spot', '', balances)];
}

/** A JWT for one Coinbase request, signed with the CDP key (ECDSA). */
export function coinbaseJwt(keyName: string, pem: string, method: string, path: string, now = Math.floor(Date.now() / 1000)): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const data = `${b64({ alg: 'ES256', kid: keyName, nonce: randomBytes(16).toString('hex'), typ: 'JWT' })}.${b64({ sub: keyName, iss: 'cdp', nbf: now, exp: now + 120, uri: `${method} api.coinbase.com${path}` })}`;
  let key;
  try { key = createPrivateKey(pem.replace(/\\n/g, '\n')); } catch { throw new UserError('That is not the private key of a Coinbase API key. Create the key with the ECDSA algorithm and paste the whole "-----BEGIN EC PRIVATE KEY-----" block.'); }
  return `${data}.${sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

async function coinbase(creds: Record<string, string>, ctx: Ctx): Promise<LinkedAccount[]> {
  const path = '/api/v3/brokerage/accounts';
  const balances = new Map<string, number>();
  let cursor = '';
  for (let page = 0; page < 20; page++) {
    const r = await getJson<{ accounts: { currency: string; available_balance?: { value: string }; hold?: { value: string } }[]; has_next: boolean; cursor: string }>(
      ctx, 'Coinbase', `https://api.coinbase.com${path}?limit=250${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      { headers: { Authorization: `Bearer ${coinbaseJwt(creds.keyName!, creds.privateKey!, 'GET', path)}` } });
    for (const a of r.accounts) {
      add(balances, a.currency, a.available_balance?.value ?? '0');
      add(balances, a.currency, a.hold?.value ?? '0');
    }
    if (!r.has_next || !r.cursor) break;
    cursor = r.cursor;
  }
  return [await exchangeAccount(ctx, 'spot', '', balances)];
}

async function binance(creds: Record<string, string>, ctx: Ctx): Promise<LinkedAccount[]> {
  const query = `omitZeroBalances=true&timestamp=${Date.now()}`;
  const signature = createHmac('sha256', creds.apiSecret!).update(query).digest('hex');
  const r = await getJson<{ balances: { asset: string; free: string; locked: string }[] }>(ctx, 'Binance', `https://api.binance.com/api/v3/account?${query}&signature=${signature}`, { headers: { 'X-MBX-APIKEY': creds.apiKey! } });
  const balances = new Map<string, number>();
  for (const b of r.balances) {
    // Simple Earn shows flexible savings as LD + the coin (LDBTC). shortcut: a real coin named LD… of five letters or more would be misread.
    const symbol = b.asset.length >= 5 && b.asset.startsWith('LD') ? b.asset.slice(2) : b.asset;
    add(balances, symbol, b.free);
    add(balances, symbol, b.locked);
  }
  return [await exchangeAccount(ctx, 'spot', '', balances)];
}

async function bitpanda(creds: Record<string, string>, ctx: Ctx): Promise<LinkedAccount[]> {
  const headers = { 'X-Api-Key': creds.apiKey! };
  const coins = await getJson<{ data: { attributes: { cryptocoin_symbol: string; balance: string; deleted?: boolean } }[] }>(ctx, 'Bitpanda', 'https://api.bitpanda.com/v1/wallets', { headers });
  const fiat = await getJson<{ data: { attributes: { fiat_symbol: string; balance: string } }[] }>(ctx, 'Bitpanda', 'https://api.bitpanda.com/v1/fiatwallets', { headers });
  const balances = new Map<string, number>();
  for (const w of coins.data) if (!w.attributes.deleted) add(balances, w.attributes.cryptocoin_symbol.toUpperCase(), w.attributes.balance);
  for (const w of fiat.data) add(balances, w.attributes.fiat_symbol.toUpperCase(), w.attributes.balance);
  // shortcut: Bitpanda stocks, ETFs and metals (asset wallets) are not read yet.
  return [await exchangeAccount(ctx, 'spot', '', balances)];
}

// ---- Wallets: public addresses only, never a private key or seed ----

const addresses = (text: string) => text.split(/[\s,;]+/).filter(Boolean);

async function bitcoinWallet(creds: Record<string, string>, ctx: Ctx): Promise<LinkedAccount[]> {
  let sats = 0n;
  for (const a of addresses(creds.addresses!)) {
    if (/^[xyzt]pub/i.test(a)) throw new UserError('Keel reads single Bitcoin addresses, not an xpub: paste the addresses that hold coins.');
    if (!/^(bc1|[13])[a-zA-HJ-NP-Z0-9]{20,90}$/.test(a)) throw new UserError(`Not a Bitcoin address: "${a}"`);
    const r = await getJson<{ chain_stats: { funded_txo_sum: number; spent_txo_sum: number } }>(ctx, 'mempool.space', `https://mempool.space/api/address/${a}`);
    sats += BigInt(r.chain_stats.funded_txo_sum - r.chain_stats.spent_txo_sum);
  }
  return [await exchangeAccount(ctx, 'btc', 'Bitcoin', new Map([['BTC', Number(sats * 10n)]]), false)];
}

async function ethereumWallet(creds: Record<string, string>, ctx: Ctx): Promise<LinkedAccount[]> {
  let wei = 0n;
  for (const a of addresses(creds.addresses!)) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(a)) throw new UserError(`Not an Ethereum address: "${a}"`);
    const r = await getJson<{ result?: string; error?: { message: string } }>(ctx, 'Ethereum node', 'https://ethereum-rpc.publicnode.com', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [a, 'latest'] }),
    });
    if (!r.result) throw new UserError(`Ethereum node: ${r.error?.message ?? 'no balance returned'}`);
    wei += BigInt(r.result);
  }
  // shortcut: ether only; tokens (ERC-20) on the address are not read.
  return [await exchangeAccount(ctx, 'eth', 'Ethereum', new Map([['ETH', Number(wei / 1_000_000_000n)]]), false)];
}

const secret = (key: string, label: string, multiline = false) => ({ key, label, secret: true, multiline });

export const PROVIDERS: Record<string, Provider> = {
  trading212: {
    label: 'Trading 212', group: 'broker', fetch: trading212,
    fields: [secret('apiKey', 'API key'), secret('apiSecret', 'API secret')],
    help: 'In the Trading 212 app: Settings → API → Generate key, for your Invest or Stocks ISA account. Allow only the read permissions: account, portfolio, history (orders and dividends). Do not allow orders.',
  },
  etoro: {
    label: 'eToro', group: 'broker', fetch: etoro,
    fields: [secret('apiKey', 'Public API key'), secret('userKey', 'User key')],
    help: 'On eToro: Settings → Trading → API Key Management → create a key for the Real environment with the Read permission only.',
  },
  kraken: {
    label: 'Kraken', group: 'crypto', fetch: kraken,
    fields: [secret('apiKey', 'API key'), secret('apiSecret', 'Private key')],
    help: 'On Kraken: Settings → Connections & API → Create API key with only "Query funds" allowed.',
  },
  coinbase: {
    label: 'Coinbase', group: 'crypto', fetch: coinbase,
    fields: [{ key: 'keyName', label: 'API key name' }, secret('privateKey', 'Private key', true)],
    help: 'At portal.cdp.coinbase.com → API keys → Create (Secret API key), algorithm ECDSA, permission View only. The name looks like organizations/…/apiKeys/….',
  },
  binance: {
    label: 'Binance', group: 'crypto', fetch: binance,
    fields: [secret('apiKey', 'API key'), secret('apiSecret', 'Secret key')],
    help: 'On Binance: Profile → API Management → Create API (system generated) with only "Enable Reading" ticked.',
  },
  bitpanda: {
    label: 'Bitpanda', group: 'crypto', fetch: bitpanda,
    fields: [secret('apiKey', 'API key')],
    help: 'In Bitpanda: Settings → API Key → New key with the scopes Balance and Trade history only (no Transaction or Trading).',
  },
  bitcoin: {
    label: 'Bitcoin wallet', group: 'wallet', fetch: bitcoinWallet,
    fields: [{ key: 'addresses', label: 'Addresses', multiline: true }],
    help: 'Paste the public addresses that hold your coins, separated by spaces or new lines. Never a seed phrase or private key. Balances come from mempool.space.',
  },
  ethereum: {
    label: 'Ethereum wallet', group: 'wallet', fetch: ethereumWallet,
    fields: [{ key: 'addresses', label: 'Addresses', multiline: true }],
    help: 'Paste your public 0x… addresses. Never a seed phrase or private key. Balances come from a public Ethereum node (publicnode.com); tokens are not read yet.',
  },
};

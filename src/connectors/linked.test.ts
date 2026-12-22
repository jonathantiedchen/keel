import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, generateKeyPairSync, verify } from 'node:crypto';
import { openDb } from '../core/db.ts';
import { positions } from '../core/holdings.ts';
import { netWorth } from '../core/networth.ts';
import { addLinked, applyAccounts, linkedStatus, removeLinked, syncLinked, updateLinked, type LinkedAccount } from './linked.ts';
import { coinbaseJwt, krakenSymbol } from './providers.ts';

const btc = (quantity: string, value: number | null): LinkedAccount => ({ ref: 'spot', name: '', currency: 'EUR', cash: 5000, trades: [], holdings: [{ asset: 'BTC', name: 'BTC', quantity, value }] });

test('a reported balance becomes a position, corrected only when it changes, with cash and value', () => {
  const db = openDb({ path: ':memory:' });
  try {
    applyAccounts(db, { provider: 'kraken', id: 'k1' }, 'Kraken', [btc('0.5', 4_000_000)]);
    let [p] = positions(db);
    assert.deepEqual([p!.isin, p!.shares, p!.invested, p!.value, p!.needsCheck], ['BTC', '0.5', 4_000_000, 4_000_000, false]);
    // Same balance again: nothing new; the price moved, so the value did.
    assert.equal(applyAccounts(db, { provider: 'kraken', id: 'k1' }, 'Kraken', [btc('0.5', 4_400_000)]).corrected, 0);
    assert.equal(positions(db)[0]!.value, 4_400_000);
    // All sold: the position goes to zero.
    applyAccounts(db, { provider: 'kraken', id: 'k1' }, 'Kraken', [{ ...btc('0', 0), holdings: [] }]);
    [p] = positions(db);
    assert.equal(p!.shares, '0');
    const nw = netWorth(db, 'EUR');
    assert.deepEqual(nw.cash.items.map((i) => [i.name, i.amount]), [['Kraken', 5000]]);
  } finally { db.close(); }
});

test('the same coin with two providers adds up, and history plus correction match the reported count', () => {
  const db = openDb({ path: ':memory:' });
  try {
    applyAccounts(db, { provider: 'kraken', id: 'k1' }, 'Kraken', [btc('0.5', 4_000_000)]);
    applyAccounts(db, { provider: 'bitcoin', id: 'w1' }, 'Bitcoin wallet', [{ ...btc('0.25', 2_000_000), ref: 'btc', name: 'Bitcoin', cash: null }]);
    const p = positions(db)[0]!;
    assert.deepEqual([p.shares, p.value], ['0.75', 6_000_000]);
    assert.deepEqual(netWorth(db, 'EUR').noBalance, []); // a wallet holds no cash, so it is not missing a balance
    // A broker that lists one buy of 2 shares but holds 3: one share is added by correction, the buy keeps its cost.
    applyAccounts(db, { provider: 'trading212', id: 't1' }, 'Trading 212', [{
      ref: '1', name: '', currency: 'EUR', cash: 0, holdings: [{ asset: 'US0378331005', name: 'Apple', quantity: '3', value: 60_000 }],
      trades: [{ occurredAt: '2026-11-01T10:00:00', type: 'buy', isin: 'US0378331005', name: 'Apple', sharesNano: 2e9, amount: -36_000, fees: 0, taxes: 0, currency: 'EUR', ref: 't212:1:1' }],
    }]);
    const apple = positions(db).find((x) => x.isin === 'US0378331005')!;
    assert.deepEqual([apple.shares, apple.invested], ['3', 56_000]);
  } finally { db.close(); }
});

/** A fake internet: the first route whose key is in the URL answers. */
function fakeHttp(routes: Record<string, unknown>, seen: { url: string; init?: RequestInit }[] = []): typeof fetch {
  return (async (url: string | URL, init?: RequestInit) => {
    seen.push({ url: String(url), init });
    const hit = Object.keys(routes).find((k) => String(url).includes(k));
    return hit ? new Response(JSON.stringify(routes[hit]), { status: 200 }) : new Response('{"message":"not found"}', { status: 404 });
  }) as typeof fetch;
}
const prices = { '/v2/prices/BTC-EUR/spot': { data: { amount: '80000' } }, '/v2/prices/ETH-EUR/spot': { data: { amount: '3000' } } };
const ctx = (http: typeof fetch) => ({ http, wait: async () => {} });

test('Trading 212: cash, positions by ISIN, filled orders and dividends; the key is kept masked', async () => {
  const db = openDb({ path: ':memory:' });
  const real = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch; // the FX refresh after a sync
  try {
    const seen: { url: string; init?: RequestInit }[] = [];
    const http = fakeHttp({
      '/equity/account/summary': { id: 42, currency: 'EUR', cash: { availableToTrade: 100.5, inPies: 0, reservedForOrders: 0 } },
      '/equity/positions': [{ instrument: { ticker: 'AAPL_US_EQ', isin: 'US0378331005', name: 'Apple', currency: 'USD' }, quantity: 1.5, currentPrice: 200, walletImpact: { currency: 'EUR', currentValue: 280 } }],
      '/history/orders': { items: [{ order: { id: 7, side: 'BUY', ticker: 'AAPL_US_EQ', instrument: { ticker: 'AAPL_US_EQ', isin: 'US0378331005', name: 'Apple' } }, fill: { id: 9, filledAt: '2026-11-01T10:00:00Z', quantity: 1.5, type: 'TRADE', walletImpact: { currency: 'EUR', netValue: 272.73, taxes: [{ quantity: 0.41 }] } } }], nextPagePath: null },
      '/history/dividends': { items: [{ reference: 'd1', ticker: 'AAPL_US_EQ', instrument: { isin: 'US0378331005' }, quantity: 1.5, paidOn: '2026-11-15T00:00:00Z', amount: 0.34, currency: 'EUR' }], nextPagePath: null },
    }, seen);
    const r = await addLinked(db, { provider: 'trading212', creds: { apiKey: 'KEY1234', apiSecret: 'SECRET9876' } }, ctx(http));
    assert.deepEqual([r.accounts, r.inserted, r.corrected], [1, 2, 0]);
    assert.equal((seen[0]!.init!.headers as Record<string, string>).Authorization, `Basic ${Buffer.from('KEY1234:SECRET9876').toString('base64')}`);
    const p = positions(db)[0]!;
    assert.deepEqual([p.isin, p.shares, p.invested, p.dividends, p.value], ['US0378331005', '1.5', 27_273, 34, 28_000]);
    const st = linkedStatus(db);
    assert.deepEqual(st.links[0]!.shown, [{ label: 'API key', value: '…1234' }, { label: 'API secret', value: '…9876' }]);
    assert.deepEqual(st.links[0]!.accounts.map((a) => a.name), ['Trading 212']);
    assert.equal(netWorth(db, 'EUR').cash.total, 10_050);
    // A bad key on a later sync is remembered as the error and nothing changes.
    const id = st.links[0]!.id;
    await assert.rejects(syncLinked(db, id, ctx((async () => new Response('{}', { status: 401 })) as typeof fetch)), /did not accept the key/);
    assert.match(linkedStatus(db).links[0]!.lastError!, /did not accept/);
    // Editing tests the new key first: a refused one changes nothing, a working one replaces it and an empty secret is kept.
    await assert.rejects(updateLinked(db, id, { apiKey: 'BAD0000' }, ctx((async () => new Response('{}', { status: 401 })) as typeof fetch)), /did not accept the key/);
    assert.equal(linkedStatus(db).links[0]!.shown[0]!.value, '…1234');
    seen.length = 0;
    await updateLinked(db, id, { apiKey: 'KEY5678', apiSecret: '' }, ctx(http));
    assert.equal((seen[0]!.init!.headers as Record<string, string>).Authorization, `Basic ${Buffer.from('KEY5678:SECRET9876').toString('base64')}`);
    const edited = linkedStatus(db).links;
    assert.deepEqual([edited.length, edited[0]!.id, edited[0]!.shown[0]!.value, edited[0]!.lastError, edited[0]!.accounts.length], [1, id, '…5678', null, 1]);
    assert.equal(positions(db)[0]!.shares, '1.5'); // nothing counted twice
    removeLinked(db, id);
    assert.equal(linkedStatus(db).links.length, 0);
    assert.equal(positions(db).length, 1); // accounts and trades stay
  } finally { globalThis.fetch = real; db.close(); }
});

test('Kraken: a correctly signed request, legacy and staked names as plain symbols, euro as cash', async () => {
  const db = openDb({ path: ':memory:' });
  try {
    assert.deepEqual(['XXBT', 'XBT.M', 'ETH2.S', 'DOT.S', 'ZEUR', 'XXDG'].map(krakenSymbol), ['BTC', 'BTC', 'ETH', 'DOT', 'EUR', 'DOGE']);
    const seen: { url: string; init?: RequestInit }[] = [];
    const secret = Buffer.from('kraken-secret').toString('base64');
    const http = fakeHttp({ ...prices, '/0/private/Balance': { error: [], result: { XXBT: '0.0100000000', 'XBT.F': '0.0050000000', 'ETH2.S': '0.1', ZEUR: '12.34' } } }, seen);
    await addLinked(db, { provider: 'kraken', creds: { apiKey: 'k', apiSecret: secret } }, ctx(http));
    const req = seen.find((s) => s.url.includes('/0/private/Balance'))!;
    const body = String(req.init!.body);
    const nonce = /nonce=(\d+)/.exec(body)![1]!;
    const expected = createHmac('sha512', Buffer.from(secret, 'base64')).update(Buffer.concat([Buffer.from('/0/private/Balance'), createHash('sha256').update(nonce + body).digest()])).digest('base64');
    assert.equal((req.init!.headers as Record<string, string>)['API-Sign'], expected);
    assert.deepEqual(positions(db).map((p) => [p.isin, p.shares, p.value]).sort(), [['BTC', '0.015', 120_000], ['ETH', '0.1', 30_000]]);
    assert.equal(netWorth(db, 'EUR').cash.total, 1234);
  } finally { db.close(); }
});

test('Coinbase: the JWT verifies with the key and names the request; balances add available and on hold', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = privateKey.export({ type: 'sec1', format: 'pem' }).toString();
  const jwt = coinbaseJwt('organizations/o/apiKeys/k', pem.replace(/\n/g, '\\n'), 'GET', '/api/v3/brokerage/accounts', 1000);
  const [h, p, s] = jwt.split('.');
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s!, 'base64url')));
  assert.deepEqual(JSON.parse(Buffer.from(p!, 'base64url').toString()), { sub: 'organizations/o/apiKeys/k', iss: 'cdp', nbf: 1000, exp: 1120, uri: 'GET api.coinbase.com/api/v3/brokerage/accounts' });
  const db = openDb({ path: ':memory:' });
  try {
    const http = fakeHttp({ ...prices, '/api/v3/brokerage/accounts': { accounts: [
      { currency: 'BTC', available_balance: { value: '0.001' }, hold: { value: '0.001' } }, { currency: 'EUR', available_balance: { value: '50' }, hold: { value: '0' } },
    ], has_next: false, cursor: '' } });
    await addLinked(db, { provider: 'coinbase', creds: { keyName: 'organizations/o/apiKeys/k', privateKey: pem } }, ctx(http));
    assert.deepEqual(positions(db).map((x) => [x.isin, x.shares, x.value]), [['BTC', '0.002', 16_000]]);
  } finally { db.close(); }
});

test('Binance and Bitpanda: signed or keyed requests, earn balances under their coin', async () => {
  const db = openDb({ path: ':memory:' });
  try {
    const seen: { url: string; init?: RequestInit }[] = [];
    await addLinked(db, { provider: 'binance', creds: { apiKey: 'b', apiSecret: 'bs' } }, ctx(fakeHttp({ ...prices, '/api/v3/account': { balances: [{ asset: 'BTC', free: '0.01', locked: '0' }, { asset: 'LDBTC', free: '0.01', locked: '0' }] } }, seen)));
    const url = new URL(seen.find((x) => x.url.includes('/api/v3/account'))!.url);
    const query = url.search.slice(1).replace(/&signature=.*/, '');
    assert.equal(url.searchParams.get('signature'), createHmac('sha256', 'bs').update(query).digest('hex'));
    await addLinked(db, { provider: 'bitpanda', creds: { apiKey: 'p' } }, ctx(fakeHttp({ ...prices,
      '/v1/wallets': { data: [{ attributes: { cryptocoin_symbol: 'ETH', balance: '0.5' } }] }, '/v1/fiatwallets': { data: [{ attributes: { fiat_symbol: 'EUR', balance: '20' } }] } })));
    assert.deepEqual(positions(db).map((x) => [x.isin, x.shares, x.value]).sort(), [['BTC', '0.02', 160_000], ['ETH', '0.5', 150_000]]);
  } finally { db.close(); }
});

test('eToro: long positions as buys at their cost, valued at the bid; leveraged ones count as cash', async () => {
  const db = openDb({ path: ':memory:' });
  const real = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
  try {
    const http = fakeHttp({
      '/trading/info/portfolio': { clientPortfolio: { credit: 100, positions: [
        { positionID: 1, instrumentID: 1001, isBuy: true, openRate: 150, units: 2, amount: 300, leverage: 1, openDateTime: '2026-10-01T10:00:00Z' },
        { positionID: 2, instrumentID: 1002, isBuy: true, openRate: 10, units: 10, amount: 20, leverage: 5, openDateTime: '2026-10-02T10:00:00Z' },
      ], mirrors: [] } },
      '/market-data/instruments': { instrumentDisplayDatas: [{ instrumentID: 1001, instrumentDisplayName: 'Apple', symbolFull: 'AAPL' }, { instrumentID: 1002, instrumentDisplayName: 'Oil', symbolFull: 'OIL' }] },
      '/market-data/rates': { results: [{ instrumentId: 1001, bid: 200 }, { instrumentId: 1002, bid: 11 }] },
    });
    await addLinked(db, { provider: 'etoro', creds: { apiKey: 'a', userKey: 'u' } }, ctx(http));
    assert.deepEqual(positions(db).map((x) => [x.isin, x.name, x.shares, x.invested, x.value]), [['AAPL', 'Apple', '2', 30_000, 40_000]]);
    assert.equal(netWorth(db, 'USD').cash.total, 13_000); // 100 credit + leveraged 20 + 10 × 1 moved
  } finally { globalThis.fetch = real; db.close(); }
});

test('wallets: addresses only, balances summed, no xpub', async () => {
  const db = openDb({ path: ':memory:' });
  try {
    const a1 = 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh', a2 = '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2';
    await addLinked(db, { provider: 'bitcoin', creds: { addresses: `${a1}\n${a2}` } }, ctx(fakeHttp({ ...prices, [a1]: { chain_stats: { funded_txo_sum: 150_000, spent_txo_sum: 50_000 } }, [a2]: { chain_stats: { funded_txo_sum: 25_000, spent_txo_sum: 0 } } })));
    await addLinked(db, { provider: 'ethereum', creds: { addresses: '0x' + 'a'.repeat(40) } }, ctx(fakeHttp({ ...prices, publicnode: { jsonrpc: '2.0', id: 1, result: '0xde0b6b3a7640000' } })));
    assert.deepEqual(positions(db).map((x) => [x.isin, x.shares, x.value]).sort(), [['BTC', '0.00125', 10_000], ['ETH', '1', 300_000]]);
    await assert.rejects(addLinked(db, { provider: 'bitcoin', creds: { addresses: 'xpub6CUGRUonZSQ4TWtTMmzXdrXDtypWKiKrhko4egpiMZbpiaQL2jkwSB1icqYh2cfDfVxdx4df189oLKnC5fSwqPfgyP3hooxujYzAu3fDVmz' } }, ctx(fakeHttp({}))), /not an xpub/);
    assert.equal(linkedStatus(db).links.length, 2); // the failed one was not kept
  } finally { db.close(); }
});

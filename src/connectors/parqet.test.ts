import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { createHash } from 'node:crypto';
import { openDb } from '../core/db.ts';
import { positions, listTrades } from '../core/holdings.ts';
import { createAccount, importRows } from '../core/ledger.ts';
import { completeParqet, parqetBehind, parqetStatus, saveParqetConfig, startParqet, syncParqet, toTrade } from './parqet.ts';

const WORLD = 'IE00B4L5Y983';
let challenge = '';
const tokenForms: Record<string, string>[] = [];
let expiresIn = 3600;
let reject401 = false;
const seenAuth: string[] = [];
let server: Server;

const act = (id: string, type: string, extra: object = {}) => ({
  id, type, datetime: '2026-09-02T10:00:00.000Z', holdingId: 'h1', holdingAssetType: 'security', asset: { assetIdentifierType: 'isin', isin: WORLD },
  shares: 5, price: 100, amount: 500, amountNet: 501, fee: 1, tax: 0, currency: 'EUR', subAccount: 's', ...extra,
});
const pages = [
  { activities: [act('a1', 'buy'), act('a2', 'interest', { holdingAssetType: 'cash', asset: { assetIdentifierType: 'cash', holding_id: 'c' } })], cursor: 'p2' },
  { activities: [act('a3', 'sell', { datetime: '2026-11-03T12:00:00.000Z', shares: 2.5, amount: 300, fee: 1, tax: 5 }), act('a4', 'dividend', { amount: 3.21, fee: 0, tax: 0.4, shares: 2.5 })], cursor: null },
];

before(async () => {
  server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const url = new URL(req.url!, 'http://x');
    const reply = (status: number, data: object) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (url.pathname === '/oauth2/token') {
      const f = Object.fromEntries(new URLSearchParams(raw));
      tokenForms.push(f);
      if (f.grant_type === 'authorization_code' && createHash('sha256').update(f.code_verifier ?? '').digest('base64url') !== challenge) return reply(400, { error: 'invalid_grant', error_description: 'PKCE mismatch' });
      return reply(200, { access_token: `at${tokenForms.length}`, refresh_token: f.grant_type === 'authorization_code' ? 'rt1' : undefined, expires_in: expiresIn });
    }
    seenAuth.push(req.headers.authorization ?? '');
    if (reject401) return reply(401, { message: 'nope' });
    if (url.pathname === '/portfolios') return reply(200, { items: [{ id: 'pf1', name: 'Trade Republic', currency: 'EUR' }] });
    if (url.pathname === '/performance' && JSON.parse(raw).interval?.value === '1d') return reply(200, { holdings: [
      { id: 'h1', asset: { type: 'security', isin: WORLD, name: 'iShares Core MSCI World' }, currency: 'EUR', quote: null, performance: { valuation: { atIntervalStart: 280, atIntervalEnd: 276.25 }, unrealizedGains: { inInterval: { gainGross: -3.75 } } } },
    ] });
    if (url.pathname === '/performance') return reply(200, { holdings: [
      { id: 'h1', asset: { type: 'security', isin: WORLD, name: 'iShares Core MSCI World' }, currency: 'EUR', quote: { price: 110.5, datetime: '2026-11-17T10:00:00Z' }, performance: { valuation: { atIntervalEnd: 276.25 } } },
      { id: 'h2', asset: { type: 'commodity', identifier: 'gold', name: 'Gold', unit: 'g', amount: 50, purity: 999.9 }, currency: 'EUR', quote: null, performance: { valuation: { atIntervalEnd: 5400 } } },
    ] });
    if (url.pathname === '/portfolios/pf1/activities') return reply(200, url.searchParams.get('cursor') === 'p2' ? pages[1]! : pages[0]!);
    reply(404, { message: 'not found' });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const addr = server.address();
  process.env.KEEL_PARQET_API = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});
after(() => server.close());

test('toTrade: buy cost adds the fee, sale proceeds subtract fee and tax, cash is skipped', () => {
  const names = new Map([['h1', 'World']]);
  assert.deepEqual(toTrade(act('a1', 'buy') as any, names), {
    occurredAt: '2026-09-02T10:00:00.000Z', type: 'buy', isin: WORLD, name: 'World', sharesNano: 5e9, amount: -50100, fees: 100, taxes: 0, currency: 'EUR', ref: 'parqet:a1',
  });
  assert.equal(toTrade(act('x', 'sell', { amount: 300, fee: 1, tax: 5 }) as any, names)!.amount, 29400);
  assert.equal(toTrade(act('x', 'deposit') as any, names), null);
  assert.equal(toTrade(act('x', 'buy', { asset: { assetIdentifierType: 'commodity', name: 'Gold' }, holdingId: 'h2', holdingAssetType: 'commodity' }) as any, new Map())!.isin, 'parqet:h2');
});

test('sign-in with PKCE, sync with paging, values, re-sync, refresh, expiry', async () => {
  const db = openDb({ path: ':memory:' });
  assert.throws(() => startParqet(db), /client ID/);
  saveParqetConfig(db, { clientId: 'keel-test', redirectUrl: 'http://localhost:4319/parqet/callback' });

  const { url } = startParqet(db);
  const q = new URL(url).searchParams;
  assert.deepEqual([q.get('scope'), q.get('code_challenge_method'), q.get('redirect_uri')], ['portfolio:read', 'S256', 'http://localhost:4319/parqet/callback']);
  challenge = q.get('code_challenge')!;
  await assert.rejects(completeParqet(db, new URLSearchParams({ code: 'c', state: 'forged' })), /unknown or was already used/);

  const { url: url2 } = startParqet(db); // a fresh attempt replaces the first
  const q2 = new URL(url2).searchParams;
  challenge = q2.get('code_challenge')!;
  const first = await completeParqet(db, new URLSearchParams({ code: 'c', state: q2.get('state')! }));
  assert.deepEqual(first, { inserted: 3, portfolios: 1 });
  await assert.rejects(completeParqet(db, new URLSearchParams({ code: 'c', state: q2.get('state')! })), /already used/);

  const [p] = positions(db);
  assert.deepEqual([p!.name, p!.shares, p!.invested, p!.value, p!.realised, p!.dividends], ['iShares Core MSCI World', '2.5', 25050, 27625, 29400 - 25050, 321]);
  assert.deepEqual([p!.dayGain, p!.dayStart], [-375, 28000]); // whole position since the previous close
  assert.equal(listTrades(db).length, 3);
  assert.equal(parqetStatus(db).accounts.length, 1);

  assert.deepEqual(await syncParqet(db), { inserted: 0, portfolios: 1 });

  // Parqet's newest activity is of 3 November. Payments after it with no trade mean it no longer hears from the broker.
  const pay = (account: number, date: string, amount: number) => importRows(db, account, [{ date, amount, currency: 'EUR', counterparty: '', description: '' }]);
  const cash = createAccount(db, { name: 'Broker cash', currency: 'EUR', kind: 'broker' });
  pay(cash, '2026-11-20', -80100);
  assert.deepEqual(parqetBehind(db, '2026-12-01'), []); // never paid for a trade of this portfolio: another broker's account
  pay(cash, '2026-09-03', -50100); // paid for the September buy
  pay(cash, '2026-10-09', -100000); // before the newest activity: Parqet knows about it
  pay(cash, '2026-11-26', 5000); pay(cash, '2026-11-30', -30000); // money in; too fresh to tell
  const behind = { broker: 'Broker cash', newest: '2026-11-03', payments: 1, total: 80100, returned: 0, currency: 'EUR', since: '2026-11-20' };
  assert.deepEqual(parqetBehind(db, '2026-12-01'), [behind]);
  assert.equal(parqetBehind(db, '2026-12-03')[0]!.payments, 2);
  pay(cash, '2026-11-22', 64000); // the order was filled in part and the rest came back
  assert.deepEqual(parqetBehind(db, '2026-12-01'), [{ ...behind, total: 16100, returned: 64000 }]);
  pay(cash, '2026-12-02', 30000); // this one came back whole; it must not be taken off the other payment too
  assert.deepEqual(parqetBehind(db, '2026-12-03'), [{ ...behind, total: 16100, returned: 64000 }]);
  db.prepare(`UPDATE transactions SET category_id = (SELECT id FROM categories WHERE name = 'Groceries') WHERE amount_minor = -80100`).run();
  assert.deepEqual(parqetBehind(db, '2026-12-01'), []); // you said what it was

  // An expired access token is refreshed with the refresh token, which is kept when the refresh returns none.
  db.prepare(`UPDATE settings SET value = json_set(value, '$.expiresAt', 0) WHERE key = 'parqet_tokens'`).run();
  await syncParqet(db);
  assert.equal(tokenForms.at(-1)!.grant_type, 'refresh_token');
  assert.equal(tokenForms.at(-1)!.refresh_token, 'rt1');
  assert.equal(seenAuth.at(-1), `Bearer at${tokenForms.length}`);

  reject401 = true;
  await assert.rejects(syncParqet(db), /Connect Parqet again/);
  assert.match(parqetStatus(db).lastError!, /Connect Parqet again/);
  reject401 = false;
});

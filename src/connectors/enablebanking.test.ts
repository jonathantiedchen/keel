import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { openDb } from '../core/db.ts';
import { listAccounts, listTransactions } from '../core/ledger.ts';
import { completeConnection, configStatus, listConnections, removeConnection, saveConfig, startConnection, syncConnection, toRow } from './enablebanking.ts';

const APP_ID = '0b1e5a2c-1111-4222-8333-944455556666';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

// A fake Enable Banking API: checks the JWT on every call, records requests, serves canned answers.
const seen: { method: string; path: string; body: any }[] = [];
let txPages: Record<string, { transactions: object[]; continuation_key?: string }[]> = {};
let failTransactions: { status: number; error: string } | null = null;
let failBalances=false;
let appActive = true;
let shareAccounts = true;
let severalCurrencies = false;
let server: Server;

before(async () => {
  server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const [h, p, sig] = (req.headers.authorization ?? '').replace('Bearer ', '').split('.');
    const header = JSON.parse(Buffer.from(h ?? '', 'base64url').toString());
    const claims = JSON.parse(Buffer.from(p ?? '', 'base64url').toString());
    const ok = createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, sig ?? '', 'base64url')
      && header.kid === APP_ID && claims.aud === 'api.enablebanking.com' && claims.exp - claims.iat <= 86_400;
    const reply = (status: number, data: object) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (!ok) return reply(401, { message: 'bad jwt', error: 'UNAUTHORIZED' });
    const url = new URL(req.url!, 'http://x');
    if (url.pathname === '/application') return reply(200, { active: appActive, redirect_urls: ['http://127.0.0.1:4319/eb/callback', 'http://localhost/callback'] });
    seen.push({ method: req.method!, path: req.url!, body: raw ? JSON.parse(raw) : undefined });
    if (url.pathname === '/aspsps') return reply(200, { aspsps: [{ name: 'N26', country: 'DE', maximum_consent_validity: 15_552_000 }, { name: 'Trade Republic', country: 'DE', beta: true, maximum_consent_validity: 7_776_000 }] });
    if (url.pathname === '/auth') return reply(200, { url: 'https://bank.example/sign-in', authorization_id: 'a1' });
    if (url.pathname === '/sessions' && req.method === 'POST') return reply(200, {
      session_id: `s-${seen.length}`, access: { valid_until: '2099-01-01T00:00:00Z' },
      accounts: !shareAccounts ? [] : [{ uid: `uid-${seen.length}`, identification_hash: 'hash-giro', name: 'Hauptkonto', currency: severalCurrencies ? 'XXX' : 'EUR' }],
    });
    if (url.pathname.startsWith('/sessions/') && req.method === 'DELETE') return reply(200, { message: 'OK' });
    const m = /^\/accounts\/([^/]+)\/transactions$/.exec(url.pathname);
    if (m) {
      if (failTransactions) return reply(failTransactions.status, { message: 'nope', error: failTransactions.error });
      const page = Number(url.searchParams.get('continuation_key') ?? 0);
      return reply(200, txPages[m[1]!]?.[page] ?? { transactions: [] });
    }
    if(url.pathname.endsWith('/details')) return reply(200,{account_id:{iban:'DE111'},currency:'EUR',cash_account_type:'CACC'});
    if(url.pathname.endsWith('/balances') && failBalances) return reply(503,{message:'balances unavailable'});
    if (url.pathname.endsWith('/balances') && severalCurrencies) return reply(200, { balances: (seen.filter((r) => r.path.endsWith('/balances')).length % 2 ? ['EUR', 'DKK'] : ['DKK', 'EUR']).map((currency) => ({ balance_type: 'XPCD', balance_amount: { amount: currency === 'EUR' ? '80.00' : '250.00', currency } })) });
    if(url.pathname.endsWith('/balances')) return reply(200,{balances:[{balance_type:'ITBD',balance_amount:{amount:'100.00',currency:'EUR'}},{balance_type:'ITAV',balance_amount:{amount:'90.00',currency:'EUR'}}]});
    reply(404, { message: 'not found' });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const addr = server.address();
  process.env.KEEL_EB_API = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});
after(() => server.close());

const tx = (ref: string, amount: string, ind: 'CRDT' | 'DBIT', extra: object = {}) => ({
  entry_reference: ref, transaction_amount: { amount, currency: 'EUR' }, credit_debit_indicator: ind, status: 'BOOK', booking_date: '2026-11-03',
  creditor: { name: 'REWE' }, debtor: { name: 'ACME GmbH' }, remittance_information: ['Line 1', 'Line 2'], ...extra,
});

async function connect(db: ReturnType<typeof openDb>) {
  await startConnection(db, 'N26', 'DE');
  const state = seen.findLast((r) => r.path === '/auth')!.body.state as string;
  return completeConnection(db, new URLSearchParams({ code: 'c', state }));
}

test('toRow signs by indicator, picks the counterparty by direction and skips what is not booked', () => {
  const {source,counterpartyAccount,...mapped}=toRow(tx('r1', '12.30', 'DBIT'), 'EUR')!;
  assert.equal(source?.key,'r1');
  assert.deepEqual(mapped, { date: '2026-11-03', currency: 'EUR', amount: -1230, counterparty: 'REWE', description: 'Line 1 Line 2', ref: 'r1' });
  assert.equal(toRow(tx('r2', '3250.00', 'CRDT'), 'EUR')!.counterparty, 'ACME GmbH');
  assert.equal(toRow(tx('r3', '1.00', 'DBIT', { status: 'PDNG' }), 'EUR'), null);
});

test('the application is tested before it is saved, and an empty key keeps the stored one', async () => {
  const db = openDb({ path: ':memory:' });
  const good = { appId: APP_ID, privateKey: pem, redirectUrl: 'http://127.0.0.1:4319/eb/callback' };
  await assert.rejects(saveConfig(db, { ...good, privateKey: 'nope' }), /RSA private key/);
  await assert.rejects(saveConfig(db, { ...good, privateKey: '' }), /RSA private key/); // nothing stored yet
  await assert.rejects(saveConfig(db, { ...good, appId: APP_ID.replace('0', '1') }), /did not accept this application ID/);
  await assert.rejects(saveConfig(db, { ...good, redirectUrl: 'http://127.0.0.1:9/other' }), /not a redirect URL of this application/);
  appActive = false;
  try { await assert.rejects(saveConfig(db, good), /not active yet/); } finally { appActive = true; }
  assert.equal(configStatus(db).configured, false); // none of those were kept
  await saveConfig(db, good);
  await saveConfig(db, { ...good, privateKey: '', redirectUrl: 'http://localhost/callback' });
  assert.deepEqual(configStatus(db), { configured: true, appId: APP_ID, redirectUrl: 'http://localhost/callback' });
  await assert.rejects(saveConfig(db, { ...good, redirectUrl: 'http://127.0.0.1:9/other' }), /not a redirect URL/);
  assert.equal(configStatus(db).redirectUrl, 'http://localhost/callback'); // the working one stays
});

test('connect, first sync with paging, resync without duplicates, reconnect re-links, expiry, removal', async () => {
  const db = openDb({ path: ':memory:' });
  await saveConfig(db, { appId: APP_ID, privateKey: pem, redirectUrl: 'http://127.0.0.1:4319/eb/callback' });
  txPages = { 'uid-3': [
    { transactions: [tx('r1', '12.30', 'DBIT'), tx('r2', '3250.00', 'CRDT')], continuation_key: '1' },
    { transactions: [tx('r3', '5.00', 'DBIT', { status: 'PDNG' }), tx('r4', '7.50', 'DBIT')] },
  ] };

  // An unknown state is refused before anything else happens.
  await assert.rejects(completeConnection(db, new URLSearchParams({ code: 'c', state: 'forged' })), /unknown or was already used/);

  const first = await connect(db);
  assert.deepEqual([first.bank, first.accounts, first.inserted, first.syncError], ['N26', 1, 3, undefined]);
  assert.match(seen.find((r) => r.path.includes('/transactions'))!.path, /strategy=longest/);
  assert.equal(seen.findLast((r) => r.path === '/auth')!.body.redirect_url, 'http://127.0.0.1:4319/eb/callback');
  const [account] = listAccounts(db);
  assert.equal(account!.name, 'N26 Hauptkonto');
  assert.deepEqual(listTransactions(db).items.map((t) => t.amount).sort((a, b) => a - b), [-1230, -750, 325000]);

  // The same state cannot be used twice.
  const usedState = seen.findLast((r) => r.path === '/auth')!.body.state;
  await assert.rejects(completeConnection(db, new URLSearchParams({ code: 'c', state: usedState })), /already used/);

  const again = await syncConnection(db, first.id);
  assert.equal(again.inserted, 0);
  assert.match(seen.findLast((r) => r.path.includes('/transactions'))!.path, /date_from=2026-10-24/);
  const history=await syncConnection(db,first.id,{fullHistory:true});
  assert.equal(history.inserted,0);
  assert.match(seen.findLast(r=>r.path.includes('/transactions'))!.path,/strategy=longest/);
  assert.doesNotMatch(seen.findLast(r=>r.path.includes('/transactions'))!.path,/date_from/);

  // Renewing consent gives a new session and a new uid; the account (same hash) keeps its history.
  const second = await connect(db);
  assert.equal(listAccounts(db).length, 1);
  assert.deepEqual(listConnections(db).map((c) => [c.id, c.accounts.length]), [[second.id, 1]]); // the emptied old one is gone

  // Another bank reporting the same account hash does not take the account over.
  await startConnection(db, 'Trade Republic', 'DE');
  await completeConnection(db, new URLSearchParams({ code: 'c', state: seen.findLast((r) => r.path === '/auth')!.body.state }));
  assert.equal(listAccounts(db).length, 2);
  assert.equal(listConnections(db).find((c) => c.id === second.id)!.accounts.length, 1);

  failTransactions = { status: 401, error: 'EXPIRED_SESSION' };
  await assert.rejects(syncConnection(db, second.id), /nope/);
  assert.equal((listConnections(db).find((c) => c.id === second.id) as any).status, 'expired');
  failTransactions = null;

  await removeConnection(db, second.id);
  assert.ok(seen.some((r) => r.method === 'DELETE' && r.path.startsWith('/sessions/')));
  assert.equal(listAccounts(db)[0]!.transactions, 3); // history stays
});


test('a sign-in that shares no accounts says why, and signing in again replaces it', async () => {
  const db = openDb({ path: ':memory:' });
  await saveConfig(db, { appId: APP_ID, privateKey: pem, redirectUrl: 'http://127.0.0.1:4319/eb/callback' });
  shareAccounts = false;
  try {
    const r = await connect(db);
    assert.equal(r.accounts, 0);
    assert.match(r.syncError!, /only shares accounts linked .* N26 in Germany/);
  } finally { shareAccounts = true; }
  await assert.rejects(syncConnection(db, (listConnections(db)[0] as { id: number }).id), /only shares accounts linked .* N26 in Germany/);
  assert.match((listConnections(db)[0] as unknown as { lastError: string }).lastError, /linked/);
  await connect(db);
  assert.equal(listConnections(db).length, 1);
  assert.equal(listConnections(db)[0]!.accounts.length, 1);
});

test('an account in several currencies takes the currency of its balance and keeps to it; slow rates do not hold up the sync', async () => {
  const db = openDb({ path: ':memory:' });
  await saveConfig(db, { appId: APP_ID, privateKey: pem, redirectUrl: 'http://127.0.0.1:4319/eb/callback' });
  const real = globalThis.fetch;
  let syncedBeforeRates: unknown;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (!String(url).includes('/D.')) return real(url, init);
    syncedBeforeRates = (listConnections(db)[0] as unknown as { lastSyncedAt: string | null }).lastSyncedAt;
    throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  }) as typeof fetch;
  severalCurrencies = true;
  try {
    txPages = { [`uid-${seen.length + 3}`]: [{ transactions: [tx('p1', '20.00', 'DBIT', { transaction_amount: { amount: '20.00', currency: 'DKK' } })] }] };
    const { id } = await connect(db);
    const account = () => db.prepare('SELECT currency, balance_minor AS balance, balance_currency AS bc FROM accounts').get() as { currency: string; balance: number; bc: string };
    const first = account();
    assert.notEqual(first.currency, 'XXX');
    assert.equal(first.currency, first.bc);
    await syncConnection(db, id); // the bank lists the currencies in the other order now
    assert.deepEqual(account(), first);
    assert.equal(listTransactions(db, {}).total, 1);
    assert.ok(syncedBeforeRates);
    assert.match((listConnections(db)[0] as unknown as { lastError: string }).lastError, /bookings are complete.*European Central Bank did not answer in time/);
  } finally { severalCurrencies = false; globalThis.fetch = real; txPages = {}; }
});

test('sync retains typed observations and reports balance failure without changing the last known value', async()=>{
 const db=openDb({path:':memory:'});try {
  await saveConfig(db,{appId:APP_ID,privateKey:pem,redirectUrl:'http://localhost/callback'});
  const c=await connect(db);
  const a=db.prepare('SELECT id,balance_minor,balance_type,balance_at FROM accounts').get() as any;
  assert.equal(a.balance_minor,10000);assert.equal(a.balance_type,'ITBD');assert.equal(a.balance_at,null);
  assert.equal((db.prepare('SELECT count(*) AS n FROM balance_observations').get() as any).n,2);
  assert.match((db.prepare('SELECT bank_details AS d FROM accounts').get() as any).d,/DE111/);
  failBalances=true;
  const r=await syncConnection(db,c.id);
  assert.ok(r.warnings.some(w=>w.includes('balance not updated')));
  assert.equal((db.prepare('SELECT balance_minor AS n FROM accounts').get() as any).n,10000);
  assert.match((db.prepare('SELECT balance_error AS e FROM accounts').get() as any).e,/unavailable/);
 }finally{failBalances=false;db.close();}
});

test('a repeated continuation cursor aborts the account import and leaves its watermark unchanged',async()=>{
 const db=openDb({path:':memory:'});try {
  await saveConfig(db,{appId:APP_ID,privateKey:pem,redirectUrl:'http://localhost/callback'});
  const c=await connect(db);
  const a=db.prepare('SELECT external_uid AS uid,synced_to AS mark FROM accounts').get() as any;
  txPages[a.uid]=[{transactions:[tx('new','50','DBIT')],continuation_key:'1'},{transactions:[tx('new2','60','DBIT')],continuation_key:'1'}];
  await assert.rejects(syncConnection(db,c.id),/repeated a transaction page/);
  assert.equal(listTransactions(db).total,0);
  assert.equal((db.prepare('SELECT synced_to AS mark FROM accounts').get() as any).mark,a.mark);
 }finally{db.close();}
});

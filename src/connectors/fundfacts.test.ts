import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { openDb } from '../core/db.ts';
import { handleApi, HttpError } from '../server/api.ts';
import { company, overlap, readReport, type FundStatus } from './fundfacts.ts';

const fund = {
  name: 'World Shares ETF',
  data: {
    dataAsOf: '2026-12-21', riskRating: 4, benchmarkName: 'World Index', investmentObjective: 'Follows the World Index.', holdingsBasis: 'portfolio',
    headlineMetrics: { ter: '0.20%', aum: 'EUR 1.0bn' }, keyFacts: { distribution: 'Accumulating' },
    topHoldings: [{ name: 'Alpha', weight: 5.5 }, { name: 'Beta', weight: 'n/a' }], geography: [{ label: 'Japan', weight: 6 }], sector: [],
    documents: { kid: 'https://fund.example/kid.pdf', factsheet: 'javascript:alert(1)', productPage: null },
  },
};

test('a report keeps what can be read and drops odd rows and unsafe links', () => {
  const r = readReport(fund, 'IE0000000001', '2026-12-25T10:00:00Z');
  assert.deepEqual([r.cost, r.risk, r.asOf, r.swap], ['0.20%', 4, '2026-12-21', false]);
  assert.deepEqual(r.holdings, [{ name: 'Alpha', weight: 5.5 }]);
  assert.deepEqual(r.countries, [{ name: 'Japan', weight: 6 }]);
  assert.deepEqual(r.documents, [{ label: 'Key information document', url: 'https://fund.example/kid.pdf' }]);
  const empty = readReport({ name: 'Bare fund', data: { headlineMetrics: { ter: '' }, riskRating: 9 } }, 'IE0000000001', '');
  assert.deepEqual([empty.cost, empty.risk, empty.holdings, empty.documents], [null, null, [], []]);
  assert.throws(() => readReport({ data: {} }, 'IE0000000001', ''), /cannot read/);
});

test('a swap fund shows its index, never the shares it holds as security', () => {
  const swap = { ...fund, data: { ...fund.data, holdingsBasis: 'substituteBasket', indexTopHoldings: [{ name: 'Index share', weight: 3 }] } };
  assert.deepEqual(readReport(swap, 'IE0000000001', '').holdings, [{ name: 'Index share', weight: 3 }]);
  assert.deepEqual(readReport({ ...swap, data: { ...swap.data, indexTopHoldings: undefined } }, 'IE0000000001', '').holdings, []);
});

test('the key is checked first, a lookup sends only the ISIN, runs once at a time and is saved', async () => {
  const seen: string[] = [];
  let release = () => {};
  const server = createServer((q, r) => {
    seen.push(`${q.method} ${q.url}`);
    const reply = (status: number, body: unknown) => {
      r.writeHead(status, { 'content-type': 'application/json', 'X-RateLimit-Remaining': '4', 'X-RateLimit-Limit': '5', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 3600) });
      r.end(JSON.stringify(body));
    };
    if (q.headers.authorization !== 'Bearer good-key-1234') reply(401, { error: { code: 'invalid_api_key', message: 'no' } });
    else if (q.url === '/me') reply(200, {});
    else if (q.url === '/funds/IE0000000001') release = () => reply(200, fund);
    else reply(404, { error: { code: 'fund_not_found', reason: 'not_a_fund', message: 'share' } });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  process.env.KEEL_FUNDFACTS_API = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const db = openDb({ path: ':memory:' });
  const call = (method: string, path: string, body?: unknown) => handleApi(db, method, new URL(`http://localhost${path}`), async () => JSON.stringify(body)) as Promise<FundStatus>;
  const refused = (p: Promise<unknown>, why: RegExp) => assert.rejects(p, (e) => e instanceof HttpError && e.status === 400 && why.test(e.message));
  try {
    await refused(call('POST', '/api/funds/IE0000000001'), /key first/);
    await refused(call('PUT', '/api/funds/key', { apiKey: 'wrong-key-1234' }), /did not accept/);
    assert.equal((await call('GET', '/api/funds')).keyHint, null);
    assert.equal((await call('PUT', '/api/funds/key', { apiKey: 'good-key-1234' })).keyHint, '…1234');

    const both = [call('POST', '/api/funds/ie0000000001'), call('POST', '/api/funds/IE0000000001')];
    while (!seen.includes('GET /funds/IE0000000001')) await new Promise((ok) => setTimeout(ok, 5));
    await handleApi(db, 'POST', new URL('http://localhost/api/accounts'), async () => JSON.stringify({ name: 'Meanwhile', kind: 'bank', currency: 'EUR' })); // not blocked
    release();
    const [a] = await Promise.all(both);
    assert.equal(seen.filter((x) => x === 'GET /funds/IE0000000001').length, 1);
    assert.equal(a!.reports[0]!.name, 'World Shares ETF');
    assert.deepEqual(a!.left, { remaining: 4, limit: 5 });

    await refused(call('POST', '/api/funds/IE0000000002'), /not a fund/);
    await refused(call('POST', '/api/funds/NOTANISIN'), /12 characters/);
    assert.equal((await call('GET', '/api/funds')).reports.length, 1);
    const gone = await call('DELETE', '/api/funds/key');
    assert.deepEqual([gone.keyHint, gone.left, gone.reports], [null, null, []]);
  } finally { db.close(); server.close(); server.closeAllConnections(); delete process.env.KEEL_FUNDFACTS_API; }
});

test('overlap counts a company once, however an issuer writes it and whatever its share class', () => {
  const r = (holdings: { name: string; weight: number }[]) => ({ ...readReport(fund, 'IE0000000001', ''), holdings });
  const o = overlap(r([{ name: 'Northwind Inc. Class A', weight: 3 }, { name: 'Northwind Inc. Class C', weight: 2 }, { name: 'Contoso Corp', weight: 4 }]),
    r([{ name: 'NORTHWIND', weight: 6 }, { name: 'CONTOSO CORPORATION', weight: 1 }, { name: 'Fabrikam', weight: 9 }]));
  assert.deepEqual([o.atLeast, o.listed], [6, [9, 16]]);
  assert.equal(o.companies.length, 2);
  for (const same of [['Nordwind A/S', 'NORDWIND AS', 'Nordwind'], ['Contoso N.V.', 'CONTOSO NV'], ['Fabrikam S.p.A.', 'Fabrikam SpA'], ['Litware.com Inc.', 'LITWARE COM INC', 'Litware']]) assert.equal(new Set(same.map(company)).size, 1, same.join());
  assert.notEqual(company('Contoso Bank'), company('Contoso Motors'));
});

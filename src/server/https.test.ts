import assert from 'node:assert/strict';
import { request as httpRequest, type RequestListener } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { createBoth } from './https.ts';

const echo: RequestListener = (req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c)).on('end', () => res.end(`${'encrypted' in req.socket ? 'https' : 'http'} ${req.url} ${Buffer.concat(chunks).length}`));
};
const ask = (make: typeof httpRequest, port: number, path: string, body = '') => new Promise<string>((ok, fail) => {
  const req = make({ host: '127.0.0.1', port, path, method: 'POST', agent: false, rejectUnauthorized: false } as object, (res) => {
    let text = '';
    res.on('data', (c) => { text += c; }).on('end', () => ok(text));
  });
  req.on('error', fail).end(body);
});
const listen = async (...args: Parameters<typeof createBoth>) => {
  const server = createBoth(...args);
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { server, port: (server.address() as AddressInfo).port };
};

test('http and https are answered on the same port', async () => {
  const { server, port } = await listen(echo);
  try {
    const big = 'x'.repeat(3_000_000);
    assert.deepEqual(await Promise.all([
      ask(httpsRequest as typeof httpRequest, port, '/eb/callback?code=1'), ask(httpsRequest as typeof httpRequest, port, '/b', big),
      ask(httpRequest, port, '/c'), ask(httpRequest, port, '/d', big),
    ]), ['https /eb/callback?code=1 0', 'https /b 3000000', 'http /c 0', 'http /d 3000000']);
  } finally { server.close(); }
});

test('without a certificate http keeps working', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { server, port } = await listen(echo, () => Promise.reject(new Error('no openssl')));
  try {
    await assert.rejects(ask(httpsRequest as typeof httpRequest, port, '/a'));
    assert.equal(await ask(httpRequest, port, '/b'), 'http /b 0');
  } finally { server.close(); }
});

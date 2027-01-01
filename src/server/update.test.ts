import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { genuine, prepareUpdate } from './update.ts';

// The whole update with the real app: node mac/update-test.mjs
test('update: only a file with the right signature gets past the download', async () => {
  const mine = generateKeyPairSync('ed25519'), other = generateKeyPairSync('ed25519'), file = Buffer.from('a disk image');
  const key = mine.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const by = (pair: typeof mine, body = file) => sign(null, body, pair.privateKey).toString('base64');
  assert.equal(genuine(file, `${by(mine)}\n`, key), true);
  for (const wrong of [by(other), by(mine, Buffer.from('another image')), '', 'Not Found']) assert.equal(genuine(file, wrong, key), false);
  assert.equal(genuine(file, by(mine)), false, 'the released key is not this one');

  let signature: string | null = by(other);
  const server = createServer((req, res) => { if (signature === null) res.statusCode = 404; res.end(req.url!.endsWith('.sig') ? signature : file); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  process.env.KEEL_UPDATE_FILES = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const dir = mkdtempSync(join(tmpdir(), 'keel-apps-'));
  try {
    await assert.rejects(prepareUpdate('9.9.9', join(dir, 'Keel.app'), key), /does not have Keel's signature/);
    signature = null;
    await assert.rejects(prepareUpdate('9.9.9', join(dir, 'Keel.app'), key), /HTTP 404.*Nothing has changed/);
    assert.deepEqual(readdirSync(dir), []);
  } finally { server.close(); rmSync(dir, { recursive: true }); delete process.env.KEEL_UPDATE_FILES; }
});

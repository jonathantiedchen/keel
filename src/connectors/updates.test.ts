import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import pkg from '../../package.json' with { type: 'json' };
import { openDb } from '../core/db.ts';
import { checkForUpdate, setUpdateCheck, updateStatus } from './updates.ts';

test('updates: asks once a day, names only a newer version, tries again after a failure, and asks nothing when switched off', async () => {
  let tag = 'v99.10.0', asked = 0;
  const server = createServer((_, res) => { asked++; res.writeHead(tag ? 200 : 503).end(JSON.stringify({ tag_name: tag })); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  process.env.KEEL_UPDATE_API = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const db = openDb({ path: ':memory:' }), day = 24 * 3_600_000;
  let t = Date.now();
  try {
    assert.deepEqual(updateStatus(db), { on: true, latest: null, by: 'own' });
    assert.equal(await checkForUpdate(db, t), true);
    assert.equal(updateStatus(db).latest, '99.10.0');
    assert.equal(await checkForUpdate(db, t + day - 1), false, 'not twice a day');

    tag = '';
    await assert.rejects(checkForUpdate(db, t + day), /503/);
    assert.equal(updateStatus(db).latest, '99.10.0', 'a failure forgets nothing');
    tag = 'v1.0.0"><script>';
    await assert.rejects(checkForUpdate(db, t + day), /no version/);

    for (const same of [pkg.version, '0.1.9']) { // 0.1.9 is older than 0.1.10, though "9" sorts after "1"
      tag = `v${same}`;
      assert.equal(await checkForUpdate(db, t += 2 * day), true);
      assert.equal(updateStatus(db).latest, null, same);
    }

    tag = 'v99.11.0';
    await checkForUpdate(db, t += 2 * day);
    const before = asked;
    assert.equal(setUpdateCheck(db, false).latest, null);
    assert.equal(await checkForUpdate(db, t + 9 * day), false);
    assert.equal(asked, before);

    assert.equal(await checkForUpdate(db, t, true), true, 'a click looks at once, also when switched off');
    assert.deepEqual(updateStatus(db), { on: false, latest: '99.11.0', by: 'own' });
    setUpdateCheck(db, false);
    setUpdateCheck(db, true);
    assert.equal(await checkForUpdate(db, t), true, 'switched on again, it looks at once');
  } finally { server.close(); db.close(); delete process.env.KEEL_UPDATE_API; }
});

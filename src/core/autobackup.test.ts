import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { autoBackupIfDue, autoBackupStatus, outdated, setAutoBackup } from './autobackup.ts';
import { previewBackup } from './backup.ts';
import { openDb } from './db.ts';
import { createAccount } from './ledger.ts';

const password = 'a long enough test password', DAY = 86_400_000, start = Date.parse('2026-12-01T08:00:00Z');

test('automatic backups: made when due, opened by the password, retried hourly after a failure, and only their own old files go', async () => {
  const db = openDb({ path: ':memory:' }), root = mkdtempSync(join(tmpdir(), 'keel-auto-')), dir = join(root, 'Keel backups');
  const files = () => readdirSync(dir).filter((f) => f.startsWith('keel-auto-')).sort();
  try {
    createAccount(db, { name: 'Bank', currency: 'EUR', kind: 'bank' });
    assert.equal(await autoBackupIfDue(db, start), false, 'off by default');
    const on = await setAutoBackup(db, { every: 1, dir, password }, start);
    assert.deepEqual(on, { every: 1, dir, last: '2026-12-01T08:00:00.000Z', error: '' });
    assert.equal((await previewBackup(readFileSync(join(dir, files()[0]!), 'utf8'), password)).counts.accounts, 1);
    assert.ok(!JSON.stringify(db.prepare('SELECT * FROM settings').all()).includes(password), 'the password is not kept');

    assert.equal(await autoBackupIfDue(db, start + DAY - 1), false);
    assert.equal(await autoBackupIfDue(db, start + DAY), true);
    assert.equal(files().length, 2);
    await previewBackup(readFileSync(join(dir, files()[1]!), 'utf8'), password);

    renameSync(dir, `${dir} away`); // the drive is not connected
    assert.equal(await autoBackupIfDue(db, start + 2 * DAY), false);
    assert.match(autoBackupStatus(db).error, /is not there/);
    assert.equal(existsSync(dir), false, 'not created on the wrong disk');
    renameSync(`${dir} away`, dir);
    assert.equal(await autoBackupIfDue(db, start + 2 * DAY + 60_000), false, 'waits an hour');
    assert.equal(await autoBackupIfDue(db, start + 2 * DAY + 3_600_000), true);
    assert.equal(autoBackupStatus(db).error, '');

    const others = ['keel-auto-ffffffff-2020-01-01T08-00-00-000Z.keel-backup', 'keel-2020-01-01T08-00-00-000Z.keel-backup', 'letter.txt'];
    for (const f of others) writeFileSync(join(dir, f), 'x');
    for (let d = 4; d <= 14; d++) assert.equal(await autoBackupIfDue(db, start + d * DAY), true);
    for (const f of others) assert.ok(existsSync(join(dir, f)), f);
    assert.equal(files().length - 1, 7, 'the newest seven, among them the newest of the month');

    await setAutoBackup(db, { every: 7, dir, password: '' }, start + 20 * DAY); // no new password: the old one still opens it
    await previewBackup(readFileSync(join(dir, files().filter((f) => !f.includes('ffffffff')).at(-1)!), 'utf8'), password);
    await setAutoBackup(db, { every: 0, dir: '', password: '' });
    assert.equal(autoBackupStatus(db).every, 0);
    assert.ok(files().length > 1, 'switching off deletes no file');
  } finally { db.close(); rmSync(root, { recursive: true, force: true }); }
});

test('automatic backups: a bad folder or password saves nothing, and old files thin out to one a month', async () => {
  const db = openDb({ path: ':memory:' }), root = mkdtempSync(join(tmpdir(), 'keel-auto-'));
  try {
    writeFileSync(join(root, 'file'), 'x');
    await assert.rejects(() => setAutoBackup(db, { every: 1, dir: 'backups', password }), /full path/);
    await assert.rejects(() => setAutoBackup(db, { every: 1, dir: root, password: '' }), /Choose a password/);
    await assert.rejects(() => setAutoBackup(db, { every: 1, dir: root, password: 'short' }), /12/);
    await assert.rejects(() => setAutoBackup(db, { every: 1, dir: join(root, 'file'), password }));
    assert.equal(autoBackupStatus(db).every, 0);
  } finally { db.close(); rmSync(root, { recursive: true, force: true }); }

  const daily = Array.from({ length: 500 }, (_, i) => `keel-auto-0a0a0a0a-${new Date(start - i * DAY).toISOString().replace(/[:.]/g, '-')}.keel-backup`);
  const gone = new Set(outdated(daily)), kept = daily.filter((f) => !gone.has(f)).map((f) => f.slice(19, 29));
  assert.deepEqual(kept.slice(0, 7), ['2026-12-01', '2026-11-30', '2026-11-29', '2026-11-28', '2026-11-27', '2026-11-26', '2026-11-25']);
  assert.deepEqual(kept.slice(7), ['2026-10-31', '2026-09-30', '2026-08-31', '2026-07-31', '2026-06-30', '2026-05-31', '2026-04-30', '2026-03-31', '2026-02-28', '2026-01-31']);
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('the install command changes nothing while the Mac app runs', () => {
  const home = mkdtempSync(join(tmpdir(), 'keel-home-')), bin = mkdtempSync(join(tmpdir(), 'keel-bin-'));
  const command = (name: string, does: string) => writeFileSync(join(bin, name), `#!/bin/sh\n${does}\n`, { mode: 0o755 });
  const install = (env = {}) => spawnSync('/bin/bash', ['install.sh'], { encoding: 'utf8', env: { HOME: home, PATH: `${bin}:${process.env.PATH}`, ...env } });
  try {
    command('uname', 'echo Darwin');
    command('launchctl', 'echo "launchctl was called" >&2; exit 1');
    command('git', 'echo "git was called" >&2; exit 1'); // as far as an installation may get here
    command('pgrep', 'exit 0');
    const beside = install();
    assert.equal(beside.status, 1);
    assert.match(beside.stdout, /The Keel app is running/);
    assert.equal(beside.stderr, '');
    assert.match(install({ KEEL_NO_SERVICE: '1' }).stderr, /git was called/); // without the service they do not meet
    command('pgrep', 'exit 1');
    assert.match(install().stderr, /git was called/);
    assert.deepEqual(readdirSync(home), []);
  } finally { for (const d of [home, bin]) rmSync(d, { recursive: true, force: true }); }
});

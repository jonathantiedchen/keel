import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keychainKey } from './db.ts';

test('the key only goes where it survives a restart, and a missing keychain is explained', () => {
  const saved: string[] = [];
  let options: unknown;
  class Works {
    constructor(_service: string, _user: string, o?: unknown) { options = o; }
    getPassword() { return saved[0] ?? null; }
    setPassword(key: string) { saved.push(key); }
  }
  const key = keychainKey('/nowhere/keel.db', Works);
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(keychainKey('/nowhere/keel.db', Works), key);
  assert.deepEqual(options, { linux: { store: 'secret-service' } }); // never the kernel keyring

  class NoStore extends Works { constructor(s: string, u: string) { super(s, u); throw new Error('no secret service'); } }
  assert.throws(() => keychainKey('/nowhere/keel.db', NoStore), /cannot use this computer's keychain.*no secret service/);

  saved.length = 0; // the database is there, its key is not: never make a new one
  assert.throws(() => keychainKey(import.meta.filename, Works), /no key for the existing database/);
  assert.equal(saved.length, 0);
});

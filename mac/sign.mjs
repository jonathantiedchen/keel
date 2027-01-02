// Signs build-mac/Keel.dmg for the Update button, which installs nothing without this signature:
//   node mac/sign.mjs          writes build-mac/Keel.dmg.sig. Every release needs both files
//   node mac/sign.mjs new-key  once: makes the key. It stays in this Mac's keychain; the public half goes into src/server/update.ts
// Keep a copy of the key: without it, everyone has to install the next version by hand.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Entry } from '@napi-rs/keyring';
import { genuine } from '../src/server/update.ts';

const entry = new Entry('Keel release key', 'keel-releases');
const publicHalf = (key) => createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64');
let saved = entry.getPassword();

if (process.argv[2] === 'new-key') {
  if (saved) throw new Error('There is a key already. Another one would lock out every Keel that is installed.');
  saved = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
  entry.setPassword(saved);
  console.log(`Public half: ${publicHalf(createPrivateKey({ key: Buffer.from(entry.getPassword(), 'base64'), type: 'pkcs8', format: 'der' }))}`);
} else {
  if (!saved) throw new Error('No key in this keychain. Put your copy back as "Keel release key", account "keel-releases".');
  const file = readFileSync('build-mac/Keel.dmg');
  const signature = sign(null, file, createPrivateKey({ key: Buffer.from(saved, 'base64'), type: 'pkcs8', format: 'der' })).toString('base64');
  if (!genuine(file, signature)) throw new Error('This key does not match the public half in src/server/update.ts.');
  writeFileSync('build-mac/Keel.dmg.sig', `${signature}\n`);
  console.log('Signed: build-mac/Keel.dmg.sig');
}

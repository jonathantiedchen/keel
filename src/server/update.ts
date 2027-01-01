// The Mac app's Update button: downloads the new version, checks that the maintainer signed it and puts it next to the running app.
// Then the server ends with UPDATE_READY, and the app swaps the two (update() in mac/Keel.swift).
import { execFile } from 'node:child_process';
import { createPublicKey, verify } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { UserError } from '../connectors/enablebanking.ts';
import { setProgress } from '../core/progress.ts';

export const UPDATE_READY = 75; // the same number as in mac/Keel.swift
const PUBLIC_KEY = 'MCowBQYDK2VwAyEAxAInnG3ASVHPJYx3WHRD3Qn0y/FwKXmv6E7mjJ3b3zQ='; // its private half is made by mac/sign.mjs
const MAX = 400 * 1024 * 1024;
const files = () => process.env.KEEL_UPDATE_FILES ?? 'https://github.com/jonathantiedchen/keel/releases/download/';
const run = promisify(execFile);

export function genuine(file: Buffer, signature: string, key = PUBLIC_KEY): boolean {
  return verify(null, file, createPublicKey({ key: Buffer.from(key, 'base64'), type: 'spki', format: 'der' }), Buffer.from(signature.trim(), 'base64'));
}

async function download(url: string, onPart: (done: number, total: number) => void = () => {}): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  let done = 0;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Keel' }, signal: AbortSignal.timeout(30 * 60_000) });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length') ?? 0);
    for await (const part of res.body) {
      if ((done += part.length) > MAX) throw new Error('the file is too large');
      parts.push(part);
      onPart(done, total);
    }
  } catch (e) { throw new UserError(`The download did not work (${(e as Error).message}). Nothing has changed.`); }
  return Buffer.concat(parts);
}

/** Leaves the new app at `.Keel-update.app` beside the running one, or changes nothing. */
export async function prepareUpdate(version: string, app: string, key = PUBLIC_KEY): Promise<void> {
  const step = (name: string, done: number, total: number) => setProgress('update', { step: name, done, total });
  const work = await mkdtemp(join(tmpdir(), 'keel-update-')), image = join(work, 'Keel.dmg'), disk = join(work, 'disk');
  const fresh = join(dirname(app), '.Keel-update.app'); // the same folder: the same disk, and it shows now whether Keel may write there
  const mb = (n: number) => Math.round(n / 1_000_000);
  try {
    const signature = (await download(`${files()}v${version}/Keel.dmg.sig`)).toString();
    const file = await download(`${files()}v${version}/Keel.dmg`, (done, total) => step('Downloading, in MB', mb(done), mb(total)));
    if (!genuine(file, signature, key)) throw new UserError('The downloaded file does not have Keel\'s signature, so it was not installed. Nothing has changed. Please report this: it can be a damaged download or a harmful file.');
    step('Unpacking, step', 1, 2);
    await writeFile(image, file);
    await mkdir(disk);
    await run('/usr/bin/hdiutil', ['attach', '-quiet', '-nobrowse', '-readonly', '-mountpoint', disk, image]);
    try {
      await rm(fresh, { recursive: true, force: true });
      await run('/usr/bin/ditto', [join(disk, 'Keel.app'), fresh]);
    } catch (e) {
      throw new UserError(`Keel could not write to ${dirname(app)} (${(e as Error).message.trim().split('\n').pop()}). Nothing has changed. Install the new version by hand instead.`);
    } finally { await run('/usr/bin/hdiutil', ['detach', '-quiet', '-force', disk]); }
    step('Unpacking, step', 2, 2);
    await run('/usr/bin/codesign', ['--verify', '--strict', fresh]);
    // An older version is signed too: the file must be the one that was asked for.
    const { stdout } = await run('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', join(fresh, 'Contents/Info.plist')]);
    if (stdout.trim() !== version) throw new UserError(`The download contains Keel ${stdout.trim()}, not ${version}. Nothing has changed.`);
  } catch (e) {
    await rm(fresh, { recursive: true, force: true }).catch(() => {});
    throw e;
  } finally {
    setProgress('update', null);
    await rm(work, { recursive: true, force: true });
  }
}

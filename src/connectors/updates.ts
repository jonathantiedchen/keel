// Looks once a day for a newer Keel on GitHub. It only says so: installing stays with the person.
import { resolve } from 'node:path';
import pkg from '../../package.json' with { type: 'json' };
import { getSetting, putSetting } from '../ai/client.ts';
import type { Db } from '../core/db.ts';

const api = () => process.env.KEEL_UPDATE_API ?? 'https://api.github.com/repos/jonathantiedchen/keel/releases/latest';
const newer = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true }) > 0;

/** How this Keel was installed decides how it is updated. `own`: a checkout, or Windows. */
function installedBy(): 'app' | 'script' | 'own' {
  if (process.env.KEEL_APP) return 'app';
  return resolve(import.meta.dirname, '../..').endsWith('/.local/share/keel') ? 'script' : 'own';
}

export function updateStatus(db: Db) {
  const on = getSetting(db, 'update_check') !== '0', latest = getSetting(db, 'update_latest');
  return { on, latest: on && latest && newer(latest, pkg.version) ? latest : null, by: installedBy() };
}

export function setUpdateCheck(db: Db, on: boolean) {
  putSetting(db, 'update_check', on ? '1' : '0');
  return updateStatus(db);
}

/** The server calls it every hour, so a failed check, such as one without internet, is tried again then. */
export async function checkForUpdate(db: Db, now = Date.now()): Promise<boolean> {
  const last = Number(getSetting(db, 'update_checked') ?? 0);
  if (!updateStatus(db).on || (last <= now && now - last < 24 * 3_600_000)) return false;
  const res = await fetch(api(), { headers: { 'User-Agent': 'Keel' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status}`);
  const version = /^v(\d+\.\d+\.\d+)$/.exec(String((await res.json() as { tag_name?: unknown }).tag_name))?.[1];
  if (!version) throw new Error('GitHub named no version');
  putSetting(db, 'update_latest', version);
  putSetting(db, 'update_checked', String(now));
  return true;
}

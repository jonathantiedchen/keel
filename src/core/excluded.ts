// Accounts the person leaves out of everything: still synced and kept, so including them again restores every number,
// but no total, list, chart, suggestion or chat lookup sees them. Kept in settings, so no schema change.
import type { Db } from './db.ts';

const KEY = 'excluded_accounts';
/** SQL: the ids of excluded accounts, for `x NOT IN ${EXCLUDED}`. */
export const EXCLUDED = `(SELECT value FROM json_each(coalesce((SELECT value FROM settings WHERE key = '${KEY}'), '[]')))`;
/** SQL: booking `t` is on an included account. */
export const included = (t = 't') => `${t}.account_id NOT IN ${EXCLUDED}`;
/** SQL: booking `t` is one side of a transfer between two included accounts, so it is neutral. Money moved to or from an
 *  excluded account counts like money to or from anyone else. */
export const paired = (t = 't') => `(${t}.transfer_peer_id IS NOT NULL AND (SELECT p.account_id FROM transactions p WHERE p.id = ${t}.transfer_peer_id) NOT IN ${EXCLUDED})`;

export function excludedAccounts(db: Db): number[] {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as number[]) : [];
}

export function setExcluded(db: Db, accountId: number, exclude: boolean): void {
  if (!db.prepare('SELECT 1 FROM accounts WHERE id = ?').get(accountId)) throw new Error(`No account ${accountId}`);
  const ids = new Set(excludedAccounts(db));
  if (exclude) ids.add(accountId); else ids.delete(accountId);
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify([...ids].sort((a, b) => a - b)));
}

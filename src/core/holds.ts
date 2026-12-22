// What kinds of assets the user holds, from Settings. Unticked kinds are left out of the menus and pages, but only while
// nothing of that kind is recorded: data is never hidden.
import type { Db } from './db.ts';
import { ASSET_KINDS } from './manual.ts';

export const ASSET_CLASSES = ['securities', 'metals', ...ASSET_KINDS] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];
const KEY = 'hidden_asset_classes';
// Until you choose: securities on, gold and silver and the hand-valued types off, so a bank-and-broker user sees neither.
export const DEFAULT_HIDDEN: AssetClass[] = ['metals', ...ASSET_KINDS];

export function hiddenClasses(db: Db): AssetClass[] {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  const known = new Set<string>(ASSET_CLASSES);
  return row ? (JSON.parse(row.value) as string[]).filter((c): c is AssetClass => known.has(c)) : [...DEFAULT_HIDDEN];
}

export function setHiddenClasses(db: Db, hidden: AssetClass[]): AssetClass[] {
  const list = [...new Set(hidden)];
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(list));
  return list;
}

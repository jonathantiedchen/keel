// Column choices for an import, remembered by the file's header row: the next export with the same columns opens with them.
import type { Db } from './db.ts';
import { detectDelimiter, parseCsvLines } from './csv.ts';

export type ImportKind = 'bank' | 'trades';
export interface SavedMapping { header: number; columns: Record<string, number>; feesIncluded?: boolean; accountId?: number }

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '');
const key = (kind: ImportKind, cells: string[]) => `csvmap:${kind}:${cells.map(norm).join('|')}`;

/** The mapping saved for a header row in this file, with that row's position in this file. Looks at the first 30 rows. */
export function rememberedMapping(db: Db, text: string, kind: ImportKind): SavedMapping | null {
  const rows = parseCsvLines(text, detectDelimiter(text)).slice(0, 30);
  const get = db.prepare('SELECT value FROM settings WHERE key = ?');
  for (const [header, r] of rows.entries()) {
    if (r.cells.filter((c) => c.trim()).length < 2) continue;
    const hit = get.get(key(kind, r.cells)) as { value: string } | undefined;
    if (hit) return { ...(JSON.parse(hit.value) as Omit<SavedMapping, 'header'>), header };
  }
  return null;
}

/** Saves the columns and the account used for a successful import under the file's header row. */
export function rememberMapping(db: Db, text: string, kind: ImportKind, m: SavedMapping): void {
  const cells = parseCsvLines(text, detectDelimiter(text))[m.header]?.cells;
  if (!cells) return;
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    .run(key(kind, cells), JSON.stringify({ columns: m.columns, feesIncluded: m.feesIncluded, accountId: m.accountId }));
}

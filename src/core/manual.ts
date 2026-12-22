// Assets the ledger cannot see and debts, valued by hand. A debt is stored as the positive amount owed.
import type { Db } from './db.ts';
import { minorDigits } from './money.ts';

export const ASSET_KINDS = ['property', 'vehicle', 'pension', 'valuables', 'other_asset'] as const;
export const DEBT_KINDS = ['mortgage', 'loan', 'credit_card', 'other_debt'] as const;
export type ManualKind = (typeof ASSET_KINDS)[number] | (typeof DEBT_KINDS)[number];
export const isDebt = (k: ManualKind) => (DEBT_KINDS as readonly string[]).includes(k);

/** How Keel estimates an item's value between your own valuations: a Danish price index for property, a yearly loss for a vehicle. */
export type Estimate =
  | { method: 'dk_property'; region: string; category: string }
  | { method: 'depreciation'; rate: number };

// value/asOf: the latest valuation; first/firstAsOf: the earliest, to show the change since; estimated: the latest is Keel's estimate.
export interface ManualItem { id: number; name: string; kind: ManualKind; value: number; currency: string; asOf: string; note: string; first: number; firstAsOf: string; valuations: number; estimate: Estimate | null; estimated: boolean }
export interface Valuation { asOf: string; value: number; source: 'you' | 'estimate' }
export interface ManualInput { name: string; kind: ManualKind; value: number; currency: string; asOf: string; note?: string; estimate?: Estimate | null }

export function listManual(db: Db): ManualItem[] {
  return (db.prepare(`SELECT id, name, kind, value_minor AS value, currency, as_of AS asOf, note,
      coalesce((SELECT value_minor FROM manual_values WHERE item_id = id ORDER BY as_of LIMIT 1), value_minor) AS first,
      coalesce((SELECT min(as_of) FROM manual_values WHERE item_id = id), as_of) AS firstAsOf,
      (SELECT count(*) FROM manual_values WHERE item_id = id) AS valuations, estimate,
      coalesce((SELECT source = 'estimate' FROM manual_values WHERE item_id = id ORDER BY as_of DESC LIMIT 1), 0) AS estimated
    FROM manual_items ORDER BY kind IN ('mortgage', 'loan', 'credit_card', 'other_debt'), kind, name`).all() as (Omit<ManualItem, 'estimate' | 'estimated'> & { estimate: string; estimated: number })[])
    .map((m) => ({ ...m, estimate: m.estimate ? JSON.parse(m.estimate) as Estimate : null, estimated: m.estimated === 1 }));
}

export function addManual(db: Db, m: ManualInput): number {
  minorDigits(m.currency); // validates the code
  return db.transaction(() => {
    const id = Number(db.prepare(`INSERT INTO manual_items (name, kind, value_minor, currency, as_of, note, estimate) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(m.name.trim(), m.kind, m.value, m.currency, m.asOf, m.note?.trim() ?? '', m.estimate ? JSON.stringify(m.estimate) : '').lastInsertRowid);
    db.prepare('INSERT INTO manual_values (item_id, as_of, value_minor) VALUES (?, ?, ?)').run(id, m.asOf, m.value);
    return id;
  })();
}

/** A new valuation (or remaining balance) as of a day; a second one on the same day replaces the first. The item keeps the latest. */
export function updateManual(db: Db, id: number, value: number, asOf: string): void {
  db.transaction(() => {
    if (!db.prepare('SELECT 1 FROM manual_items WHERE id = ?').get(id)) throw new Error(`No item ${id}`);
    db.prepare(`INSERT OR REPLACE INTO manual_values (item_id, as_of, value_minor, source) VALUES (?, ?, ?, 'you')`).run(id, asOf, value);
    syncLatest(db, id);
  })();
}

/** Turns estimating on (or changes how) or off. Off removes Keel's estimates, so the item shows your own latest value again. */
export function setEstimate(db: Db, id: number, estimate: Estimate | null): void {
  db.transaction(() => {
    if (db.prepare('UPDATE manual_items SET estimate = ? WHERE id = ?').run(estimate ? JSON.stringify(estimate) : '', id).changes === 0) throw new Error(`No item ${id}`);
    if (!estimate) { db.prepare(`DELETE FROM manual_values WHERE item_id = ? AND source = 'estimate'`).run(id); syncLatest(db, id); }
  })();
}

/** Removes one valuation, for a typo; your last own value cannot go (remove the item instead). */
export function deleteValuation(db: Db, id: number, asOf: string): void {
  db.transaction(() => {
    const row = db.prepare('SELECT source FROM manual_values WHERE item_id = ? AND as_of = ?').get(id, asOf) as { source: string } | undefined;
    if (!row) throw new Error(`No valuation on ${asOf}`);
    if (row.source === 'you' && (db.prepare(`SELECT count(*) AS n FROM manual_values WHERE item_id = ? AND source = 'you'`).get(id) as { n: number }).n <= 1)
      throw new Error('Your only own value cannot be removed; remove the item instead.');
    db.prepare('DELETE FROM manual_values WHERE item_id = ? AND as_of = ?').run(id, asOf);
    syncLatest(db, id);
  })();
}

export function listValuations(db: Db, id: number): Valuation[] {
  return db.prepare('SELECT as_of AS asOf, value_minor AS value, source FROM manual_values WHERE item_id = ? ORDER BY as_of').all(id) as Valuation[];
}

/** Your newest own value: estimates run from here. */
export function anchorOf(db: Db, id: number): { asOf: string; value: number } | undefined {
  return db.prepare(`SELECT as_of AS asOf, value_minor AS value FROM manual_values WHERE item_id = ? AND source = 'you' ORDER BY as_of DESC LIMIT 1`).get(id) as { asOf: string; value: number } | undefined;
}
/** Replaces Keel's estimates after `after` (your newest own value) with `rows`. A value of yours on the same day wins. */
export function replaceEstimates(db: Db, id: number, after: string, rows: { asOf: string; value: number }[]): void {
  db.transaction(() => {
    db.prepare(`DELETE FROM manual_values WHERE item_id = ? AND source = 'estimate' AND as_of > ?`).run(id, after);
    const put = db.prepare(`INSERT OR IGNORE INTO manual_values (item_id, as_of, value_minor, source) VALUES (?, ?, ?, 'estimate')`);
    for (const r of rows) if (r.asOf > after) put.run(id, r.asOf, r.value);
    syncLatest(db, id);
  })();
}

// The item's value and date are always its newest valuation, so a backdated entry does not replace today's value.
const syncLatest = (db: Db, id: number) => db.prepare(`UPDATE manual_items SET (value_minor, as_of) =
  (SELECT value_minor, as_of FROM manual_values WHERE item_id = ? ORDER BY as_of DESC LIMIT 1) WHERE id = ?`).run(id, id);

export function deleteManual(db: Db, id: number): void {
  if (db.prepare('DELETE FROM manual_items WHERE id = ?').run(id).changes === 0) throw new Error(`No item ${id}`);
}

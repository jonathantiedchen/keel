// Physical precious metals: bars and coins you hold yourself. Weight is per piece in milligrams, purity in
// ten-thousandths (999.9 is 9999), prices in minor units per kilogram of fine metal. Integers throughout.
import type { Db } from './db.ts';
import { minorDigits } from './money.ts';

export type Metal = 'gold' | 'silver';
export const TROY_OUNCE_MG = 31_103.4768;

/** Accept decimal or fractional weights, including comma decimals and the half symbol. */
export function parseWeightMg(text: string, unit: 'g' | 'oz'): number {
  const normalized = text.trim().replace(',', '.').replace(/^½$/, '1/2');
  const parts = normalized.split('/').map((part) => part.trim());
  if (parts.length > 2 || parts.some((part) => !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(part))) {
    throw new Error('Enter a weight such as 16.965, 0.5 or 1/2.');
  }
  const weight = Number(parts[0]) / (parts.length === 2 ? Number(parts[1]) : 1);
  const mg = Math.round(weight * (unit === 'oz' ? TROY_OUNCE_MG : 1000));
  if (!Number.isSafeInteger(mg) || mg < 1 || mg > 1_000_000_000) {
    throw new Error('Weight must be greater than zero and between 1 mg and 1,000 kg.');
  }
  return mg;
}

export interface PhysicalInput { name: string; metal: Metal; pieces: number; weightMg: number; purity: number; boughtOn?: string | null; cost: number; currency: string; note?: string }
export interface PhysicalAsset extends Required<Omit<PhysicalInput, 'note' | 'boughtOn'>> {
  id: number; note: string; boughtOn: string | null;
  fineMg: number; // fine metal in all pieces
  value: number | null; priceAsOf: string | null;
}

/** Fine metal in milligrams for all pieces (rounded down: never value more metal than there is). */
export const fineMg = (pieces: number, weightMg: number, purity: number) => Number((BigInt(pieces) * BigInt(weightMg) * BigInt(purity)) / 10_000n);

/** Value in minor units of `mg` fine metal at a price per kilogram. */
export const valueOf = (mg: number, perKgMinor: number) => Number((BigInt(mg) * BigInt(perKgMinor) + 500_000n) / 1_000_000n);

export function addPhysical(db: Db, a: PhysicalInput): number {
  minorDigits(a.currency); // validates the code
  return Number(db.prepare(`INSERT INTO physical_assets (name, metal, pieces, weight_mg, purity, bought_on, cost_minor, currency, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(a.name.trim(), a.metal, a.pieces, a.weightMg, a.purity, a.boughtOn ?? null, a.cost, a.currency, a.note?.trim() ?? '').lastInsertRowid);
}

export function deletePhysical(db: Db, id: number): void {
  if (db.prepare('DELETE FROM physical_assets WHERE id = ?').run(id).changes === 0) throw new Error(`No asset ${id}`);
}

export function listPhysical(db: Db): PhysicalAsset[] {
  const rows = db.prepare(`SELECT p.id, p.name, p.metal, p.pieces, p.weight_mg AS weightMg, p.purity, p.bought_on AS boughtOn, p.cost_minor AS cost,
      p.currency, p.note, m.per_kg_minor AS perKg, m.as_of AS priceAsOf
    FROM physical_assets p LEFT JOIN metal_prices m ON m.metal = p.metal AND m.currency = p.currency ORDER BY p.metal, p.name`)
    .all() as (Omit<PhysicalAsset, 'fineMg' | 'value'> & { perKg: number | null })[];
  return rows.map(({ perKg, ...r }) => {
    const fine = fineMg(r.pieces, r.weightMg, r.purity);
    return { ...r, fineMg: fine, value: perKg === null ? null : valueOf(fine, perKg) };
  });
}

export function setMetalPrice(db: Db, metal: Metal, currency: string, perKgMinor: number, asOf: string, source: string): void {
  db.prepare(`INSERT OR REPLACE INTO metal_prices (metal, currency, per_kg_minor, as_of, source) VALUES (?, ?, ?, ?, ?)`).run(metal, currency, perKgMinor, asOf, source);
}

/** The metal/currency pairs that need a price. */
export const neededPrices = (db: Db) => db.prepare('SELECT DISTINCT metal, currency FROM physical_assets').all() as { metal: Metal; currency: string }[];

export interface MetalPrice { metal: Metal; currency: string; perKg: number; asOf: string; source: string; fetchedAt: string }
export const listMetalPrices = (db: Db) =>
  db.prepare('SELECT metal, currency, per_kg_minor AS perKg, as_of AS asOf, source, fetched_at AS fetchedAt FROM metal_prices ORDER BY metal, currency').all() as MetalPrice[];

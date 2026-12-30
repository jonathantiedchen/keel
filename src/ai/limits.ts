import { z } from 'zod';
import type { Db } from '../core/db.ts';
import { getSetting, putSetting } from './client.ts';

/** Limits a person can set for their investments, in percent or months. `standard` is what Insights uses without one; null: no such check then. */
export const LIMITS: { id: string; label: string; side: 'least' | 'most'; unit: '%' | 'months'; standard: string | null }[] = [
  { id: 'stock', label: 'Largest single stock', side: 'most', unit: '%', standard: 'up to 10 %' },
  { id: 'leveraged', label: 'Leveraged products', side: 'most', unit: '%', standard: 'up to 5 %' },
  { id: 'themes', label: 'Themes, single stocks and crypto', side: 'most', unit: '%', standard: 'up to 20 %' },
  { id: 'core', label: 'Broad index funds and bonds', side: 'least', unit: '%', standard: '70 % or more' },
  { id: 'smallest', label: 'Smallest position', side: 'least', unit: '%', standard: null },
  { id: 'costs', label: 'Trading fees, of what you buy and sell', side: 'most', unit: '%', standard: null },
  { id: 'funds', label: 'Yearly fund costs', side: 'most', unit: '%', standard: null },
  { id: 'buffer', label: 'Cash reserve, months of needs', side: 'least', unit: 'months', standard: '3 to 6 months of needs' },
];
export type Limits = Record<string, number>;

/** null clears a limit. */
export const limitsSchema = z.record(z.string(), z.number().min(0).max(100).nullable())
  .refine((l) => Object.keys(l).every((id) => LIMITS.some((x) => x.id === id)), 'Unknown limit.');

export const ownLimits = (db: Db): Limits => JSON.parse(getSetting(db, 'investment_limits') ?? '{}') as Limits;
export function saveLimits(db: Db, limits: Record<string, number | null>): void {
  const set = Object.fromEntries(Object.entries(limits).filter(([, v]) => v !== null));
  if (Object.keys(set).length) putSetting(db, 'investment_limits', JSON.stringify(set));
  else db.prepare(`DELETE FROM settings WHERE key = 'investment_limits'`).run();
}

/** The target of a check when the person set their own: up to a tenth past it is "close", further is "off target". */
export function ownTarget(id: string, limits: Limits): { target: string; low: number | null; high: number | null; slack: number } | null {
  const def = LIMITS.find((l) => l.id === id), own = limits[id];
  if (!def || own === undefined) return null;
  const v = def.unit === '%' ? own / 100 : own;
  return { target: `at ${def.side} ${own} ${def.unit === '%' ? '%' : 'months of needs'}, your limit`, low: def.side === 'least' ? v : null, high: def.side === 'most' ? v : null, slack: v / 10 };
}

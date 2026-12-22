// Conversion with stored ECB reference rates (units per euro). Used to recognise transfers between currencies and to
// show one currency in the cash-flow summary (marked approximate). Exact amounts stay in their own currency.
import type { Db } from './db.ts';
import { minorDigits } from './money.ts';

/**
 * Converts with the rate of that day or the closest earlier one. `maxGapDays` limits how old that rate may be
 * (strict for matching transfers); without it the closest rate on either side is used (fine for an approximate view).
 * Returns null when no usable rate exists.
 */
export function fxConverter(db: Db, maxGapDays?: number) {
  const rates = new Map<string, { days: string[]; per: number[] }>();
  for (const r of db.prepare('SELECT day, currency, per_eur AS per FROM fx_rates ORDER BY currency, day').all() as { day: string; currency: string; per: number }[]) {
    const e = rates.get(r.currency) ?? { days: [], per: [] };
    e.days.push(r.day); e.per.push(r.per);
    rates.set(r.currency, e);
  }
  const perEur = (currency: string, day: string): number | null => {
    if (currency === 'EUR') return 1;
    const e = rates.get(currency);
    if (!e || e.days.length === 0) return null;
    let lo = 0, hi = e.days.length - 1, at = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (e.days[mid]! <= day) { at = mid; lo = mid + 1; } else hi = mid - 1; }
    if (maxGapDays !== undefined) {
      if (at < 0 || Date.parse(day) - Date.parse(e.days[at]!) > maxGapDays * 86_400_000) return null;
      return e.per[at]!;
    }
    return e.per[Math.max(at, 0)]!; // before the first rate: use the first
  };
  /** `amount` in minor units of `from`, as minor units of `to` (not rounded). */
  return (amount: number, from: string, to: string, day: string): number | null => {
    if (from === to) return amount;
    const a = perEur(from, day), b = perEur(to, day);
    return a === null || b === null ? null : (amount / a) * b * 10 ** (minorDigits(to) - minorDigits(from));
  };
}

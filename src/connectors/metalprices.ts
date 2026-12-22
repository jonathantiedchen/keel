// Spot prices for gold and silver from xaus.com: free, no key, indicative mid-market (not a tradable quote).
import type { Db } from '../core/db.ts';
import { minorDigits } from '../core/money.ts';
import { neededPrices, setMetalPrice, TROY_OUNCE_MG, type Metal } from '../core/physical.ts';
import { UserError } from './enablebanking.ts';

const apiBase = () => process.env.KEEL_XAUS_API ?? 'https://xaus.com/api/v1';

interface Spot { xau?: { price: number; currency: string; unit: string }; silver_usd_oz?: number; fx_rate?: number; price_as_of?: string; updated_at?: string; stale?: boolean }

/** Price per kilogram of fine metal in minor units. Gold comes per gram in the currency; silver only in USD per troy ounce. */
export function perKgFromSpot(s: Spot, metal: Metal, currency: string): number | null {
  const scale = 10 ** minorDigits(currency);
  if (metal === 'gold') {
    if (s.xau?.currency !== currency || s.xau.unit !== 'gram' || !(s.xau.price > 0)) return null;
    return Math.round(s.xau.price * 1000 * scale);
  }
  if (!(s.silver_usd_oz! > 0) || !(s.fx_rate! > 0)) return null;
  return Math.round(((s.silver_usd_oz! * s.fx_rate!) / TROY_OUNCE_MG) * 1_000_000 * scale);
}

/** Fetches a price for every metal and currency you hold. Network only when called. */
export async function refreshMetalPrices(db: Db): Promise<{ updated: number }> {
  const needed = neededPrices(db);
  let updated = 0;
  for (const currency of new Set(needed.map((n) => n.currency))) {
    const res = await fetch(`${apiBase()}/spot?currency=${currency}&unit=gram&compact=1`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new UserError(`Gold price source answered HTTP ${res.status}${res.status === 429 ? ' (too many requests, try again in a minute)' : ''}.`);
    const s = await res.json() as Spot;
    if (s.stale) throw new UserError('The gold price source reports a stale price; try again later.');
    for (const { metal } of needed.filter((n) => n.currency === currency)) {
      const perKg = perKgFromSpot(s, metal, currency);
      if (perKg === null) throw new UserError(`No ${metal} price in ${currency} from the price source.`);
      setMetalPrice(db, metal, currency, perKg, s.price_as_of ?? s.updated_at ?? new Date().toISOString(), 'xaus.com');
      updated++;
    }
  }
  return { updated };
}

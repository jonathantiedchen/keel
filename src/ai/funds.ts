// What the funds a person holds cost per year, and what they hold through all of them together.
import { z } from 'zod';
import type { Db } from '../core/db.ts';
import { positions, type Position } from '../core/holdings.ts';
import { company, fundStatus, isinSchema } from '../connectors/fundfacts.ts';
import { getSetting, putSetting } from './client.ts';

export type AssetClass = 'index' | 'bond' | 'theme' | 'stock' | 'crypto' | 'leveraged' | 'commodity' | 'private';

// shortcut: names only, so an unusual fund name can land in the wrong kind; use fund data by ISIN when a source for it exists.
const BROAD = /msci (world|acwi|em\b|emerging|europe|emu|usa|japan|pacific)|core msci|all.?world|\bacwi\b|ftse (all|developed|emerging|north america|japan)|s&p 500|stoxx (europe )?600|euro stoxx 50|\bdax\b|nasdaq.?100|total (world|market)|prime (global|all country)|lifestrategy|emerging markets|developed (markets|world)|\b(world|global|europe(an)?|usa?) (stock|equity|equities|index)\b/i;
/** One sector or topic, even of a broad region ("MSCI World Information Technology"). */
const SECTOR = /tech|semicon|health|pharma|biotech|clean|energy|solar|water|robot|automation|artificial|\bai\b|cyber|cloud|digital|internet|blockchain|gaming|defen[cs]e|financials|\bbanks\b|insurance|consumer|utilities|industrials|materials|\bmin(ing|ers)\b|infrastructure|real estate|\breits?\b|property|luxury|battery|mobility|uranium|agri/i;
const BOND = /\bi?bonds?\b|treasur|\bgilts?\b|\bgovt\b|aggregate|fixed income|overnight|money market|geldmarkt/i;
const COIN = /^(btc|xbt|eth|sol|solana|ada|cardano|xrp|ripple|dot|polkadot|doge|dogecoin|ltc|litecoin|bch|bnb|avax|avalanche|link|chainlink|usdt|tether|usdc|trx|tron|ton|toncoin|xlm|stellar|atom|cosmos|uni|uniswap|near)$/i;

/** What kind of product a security is, from its name. Broad index funds and bonds are the core; the rest are bets of some kind. */
export function assetClass(name: string): AssetClass {
  if (LEVERAGED.test(name)) return 'leveraged';
  if (/eltif|private markets/i.test(name)) return 'private';
  if (/\bETC\b|physical gold|physical silver/i.test(name)) return 'commodity';
  const fund = /\b(ETF|UCITS|fund|fonds)\b/i.test(name);
  if (/\b(bitcoin|ethereum)\b/i.test(name) || COIN.test(name.trim())) return 'crypto';
  if (fund ? BOND.test(name) : /anleihe/i.test(name)) return 'bond';
  if (fund) return BROAD.test(name) && !SECTOR.test(name) ? 'index' : 'theme';
  return 'stock';
}
export const LEVERAGED = /(\b\d(\.\d)?x\b|\(2x\)|leveraged|\blever|daily short|daily long|turbo|knock.?out|mini future|optionsschein|warrant)/i;

/** Has a yearly cost. Brokers often leave "ETF" out of the name of an index fund. */
const isFund = (name: string) => assetClass(name) !== 'crypto' && (/\b(ETF|ETC|UCITS|fund|fonds|eltif)\b/i.test(name) || (BROAD.test(name) && !LEVERAGED.test(name)));

/** Held now, with a value, in one currency (that of the largest position). */
export function valued(db: Db, currency?: string): Position[] {
  const open = positions(db).filter((p) => p.sharesNano > 0);
  return open.filter((p) => p.currency === (currency ?? open[0]!.currency) && p.value !== null);
}

/** Percent per year by ISIN, entered by the person or found by Keely and confirmed. null goes back to the report's figure. */
export const costsSchema = z.record(isinSchema, z.number().min(0).max(20).nullable());
const ownCosts = (db: Db) => JSON.parse(getSetting(db, 'fund_costs') ?? '{}') as Record<string, number>;
export function saveCosts(db: Db, costs: Record<string, number | null>): void {
  putSetting(db, 'fund_costs', JSON.stringify(Object.fromEntries(Object.entries({ ...ownCosts(db), ...costs }).filter(([, v]) => v !== null))));
}

/** "0.20%" or "0,2 % p.a." as a number; null when the report gives no percentage. */
export const percent = (text: string | null): number | null => { const m = /(\d+(?:[.,]\d+)?)\s*%/.exec(text ?? ''); return m ? Number(m[1]!.replace(',', '.')) : null; };

export interface FundCosts {
  funds: { isin: string; name: string; own: number | null; report: number | null; cost: number | null; perYear: number | null }[]; // cost in percent, perYear in minor units
  known: number; perYear: number; rate: number | null; // together, and as a share of the value of the funds whose cost is known
}
export function fundCosts(db: Db, held = valued(db)): FundCosts {
  const own = ownCosts(db), reports = new Map(fundStatus(db).reports.map((r) => [r.isin, percent(r.cost)]));
  const funds = held.filter((p) => isinSchema.safeParse(p.isin).success && (isFund(p.name) || reports.has(p.isin) || p.isin in own)).map((p) => {
    const mine = own[p.isin] ?? null, report = reports.get(p.isin) ?? null, cost = mine ?? report;
    return { isin: p.isin, name: p.name || p.isin, own: mine, report, cost, perYear: cost === null ? null : Math.round((p.value! * cost) / 100), value: p.value! };
  });
  const known = funds.filter((f) => f.cost !== null), value = known.reduce((n, f) => n + f.value, 0), perYear = known.reduce((n, f) => n + f.perYear!, 0);
  return { funds: funds.map(({ value: _, ...f }) => f), known: known.length, perYear, rate: value ? perYear / value : null };
}

export interface Inside {
  currency: string; total: number; // everything held in this currency that has a value
  companies: { name: string; value: number; share: number; via: string[]; direct: boolean }[]; // largest first
  compared: { funds: number; value: number; listed: number }; // funds whose holdings are known, their value, and how much of it is listed by name
  missing: string[]; // funds held without a list of holdings
}
/** Every company across all funds held, plus the shares held directly. Funds list only their largest holdings, so each figure is a minimum. */
export function insideFunds(db: Db): Inside | null {
  const held = valued(db), reports = fundStatus(db).reports;
  const byIsin = new Map(reports.filter((r) => r.holdings.length > 0).map((r) => [r.isin, r]));
  const total = held.reduce((n, p) => n + p.value!, 0), funds = held.filter((p) => byIsin.has(p.isin));
  if (!funds.length || total <= 0) return null;
  const by = new Map<string, { name: string; value: number; via: Set<string>; direct: boolean }>();
  const add = (name: string, value: number, via: string | null) => {
    const key = company(name) || name, c = by.get(key) ?? { name, value: 0, via: new Set<string>(), direct: false };
    c.value += value;
    if (via) c.via.add(via); else c.direct = true;
    by.set(key, c);
  };
  let listed = 0;
  for (const p of funds) for (const h of byIsin.get(p.isin)!.holdings) { const v = Math.round((p.value! * h.weight) / 100); listed += v; add(h.name, v, p.name || p.isin); }
  const missing: string[] = [];
  for (const p of held) if (!byIsin.has(p.isin)) {
    const name = p.name || p.isin, cls = assetClass(name);
    if (cls === 'commodity' || cls === 'private' || cls === 'crypto') continue; // no companies in it
    if (isFund(name) || reports.some((r) => r.isin === p.isin)) missing.push(name);
    else if (cls === 'stock') add(name, p.value!, null);
  }
  return {
    currency: held[0]!.currency, total,
    companies: [...by.values()].map((c) => ({ ...c, via: [...c.via], share: c.value / total })).sort((a, b) => b.value - a.value),
    compared: { funds: funds.length, value: funds.reduce((n, p) => n + p.value!, 0), listed }, missing,
  };
}

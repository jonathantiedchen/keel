// Keel's own estimates for assets valued by hand, between the values you enter:
// - property: your value moved by Danmarks Statistik's price index for property sales (table EJ56, by region and type),
//   a free official API, no key and no scraping;
// - vehicles: your value minus a fixed share each year.
// One estimate per quarter end after your newest own value, so the history shows the path. Entering a value restarts it.
import type { Db } from '../core/db.ts';
import { anchorOf, listManual, replaceEstimates, type Estimate } from '../core/manual.ts';
import { minorDigits } from '../core/money.ts';
import { UserError } from './enablebanking.ts';

export const DK_REGIONS: Record<string, string> = {
  '000': 'All Denmark', '084': 'Region Hovedstaden', '01': 'Copenhagen city', '02': 'Copenhagen suburbs', '03': 'North Zealand', '04': 'Bornholm',
  '085': 'Region Sjælland', '05': 'East Zealand', '06': 'West and South Zealand', '083': 'Region Syddanmark', '07': 'Funen', '08': 'South Jutland',
  '082': 'Region Midtjylland', '09': 'East Jutland', '10': 'West Jutland', '081': 'Region Nordjylland', '11': 'North Jutland',
};
export const DK_CATEGORIES: Record<string, string> = { '0111': 'House', '2103': 'Flat', '0801': 'Holiday home' };

type Series = Record<string, number>; // '2026K2' → index

const quarterOf = (day: string) => `${day.slice(0, 4)}K${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`;
const quarterEnd = (q: string) => { const y = Number(q.slice(0, 4)), n = Number(q.slice(5)); return new Date(Date.UTC(y, n * 3, 0)).toISOString().slice(0, 10); };
/** Quarter ends strictly after `from` and not after `to`. */
function quarterEnds(from: string, to: string): string[] {
  const out: string[] = [];
  for (let q = quarterOf(from); quarterEnd(q) <= to; q = next(q)) if (quarterEnd(q) > from) out.push(quarterEnd(q));
  return out;
}
const next = (q: string) => { const y = Number(q.slice(0, 4)), n = Number(q.slice(5)); return n === 4 ? `${y + 1}K1` : `${y}K${n + 1}`; };

/** Estimated values after `anchor`, rounded to 100 currency units. Property needs `series`; quarters past its data are skipped. */
export function computeEstimates(anchor: { asOf: string; value: number }, est: Estimate, currency: string, today: string, series?: Series): { asOf: string; value: number }[] {
  const unit = 100 * 10 ** minorDigits(currency);
  const round = (v: number) => Math.max(0, Math.round(v / unit) * unit);
  if (est.method === 'depreciation') {
    const start = Date.parse(anchor.asOf);
    return quarterEnds(anchor.asOf, today).map((d) => ({ asOf: d, value: round(anchor.value * (1 - est.rate) ** ((Date.parse(d) - start) / (365.25 * 86_400_000))) }));
  }
  const base = series?.[quarterOf(anchor.asOf)];
  if (!base) return [];
  return quarterEnds(anchor.asOf, today).flatMap((d) => { const i = series![quarterOf(d)]; return i ? [{ asOf: d, value: round(anchor.value * (i / base)) }] : []; });
}

const CACHE_DAYS = 1;
/** The index series for a region and type, cached in settings for a day. */
async function dkSeries(db: Db, region: string, category: string): Promise<Series> {
  const key = `dk_hpi:${region}:${category}`;
  const cached = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (cached) { const c = JSON.parse(cached.value) as { at: string; series: Series }; if (Date.now() - Date.parse(c.at) < CACHE_DAYS * 86_400_000) return c.series; }
  const res = await fetch('https://api.statbank.dk/v1/data', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000),
    body: JSON.stringify({ table: 'EJ56', format: 'JSONSTAT', lang: 'en', variables: [
      { code: 'OMRÅDE', values: [region] }, { code: 'EJENDOMSKATE', values: [category] }, { code: 'TAL', values: ['100'] }, { code: 'Tid', values: ['*'] }] }),
  });
  if (!res.ok) throw new UserError(`Danmarks Statistik answered HTTP ${res.status}; the property estimate stays as it was.`);
  const ds = (await res.json() as { dataset: { dimension: { Tid: { category: { index: Record<string, number> } } }; value: (number | null)[] } }).dataset;
  const series: Series = {};
  for (const [q, i] of Object.entries(ds.dimension.Tid.category.index)) if (ds.value[i] != null) series[q] = ds.value[i]!;
  if (!Object.keys(series).length) throw new UserError('Danmarks Statistik sent no index values.');
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify({ at: new Date().toISOString(), series }));
  return series;
}

/** Recomputes the estimates of every item that has them (or one item). Returns how many were updated and what failed. */
export async function refreshEstimates(db: Db, onlyId?: number, today = new Date().toLocaleDateString('en-CA')): Promise<{ updated: number; failed: string[] }> {
  let updated = 0;
  const failed: string[] = [];
  for (const m of listManual(db).filter((x) => x.estimate && (onlyId === undefined || x.id === onlyId))) {
    try {
      const anchor = anchorOf(db, m.id);
      if (!anchor) continue;
      const series = m.estimate!.method === 'dk_property' ? await dkSeries(db, m.estimate!.region, m.estimate!.category) : undefined;
      replaceEstimates(db, m.id, anchor.asOf, computeEstimates(anchor, m.estimate!, m.currency, today, series));
      updated++;
    } catch (e) { failed.push(`${m.name}: ${(e as Error).message}`); }
  }
  return { updated, failed };
}

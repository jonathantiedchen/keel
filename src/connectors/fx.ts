// ECB euro reference rates (official, free, no key). Used only to recognise transfers between accounts in different
// currencies; amounts are never converted with them.
import type { Db } from '../core/db.ts';
import { detectTransfers } from '../core/ledger.ts';

const apiBase = () => process.env.KEEL_ECB_API ?? 'https://data-api.ecb.europa.eu/service/data/EXR';
const day = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: string, n: number) => day(new Date(Date.parse(d) + n * 86_400_000));

/** Parses the ECB's CSV answer into [day, rate] pairs. */
export function parseEcbCsv(text: string): [string, number][] {
  const [head, ...lines] = text.trim().split(/\r?\n/);
  const cols = (head ?? '').split(',');
  const d = cols.indexOf('TIME_PERIOD'), v = cols.indexOf('OBS_VALUE');
  if (d < 0 || v < 0) return [];
  return lines.map((l) => l.split(',')).map((c) => [c[d]!, Number(c[v])] as [string, number]).filter(([x, r]) => /^\d{4}-\d{2}-\d{2}$/.test(x) && r > 0);
}

/**
 * Fetches the rates still missing for every non-euro currency in the ledger, from a week before the oldest
 * booking, trade or metal purchase up to today. Network only when a sync or import runs; a failure leaves matching to
 * same-currency transfers.
 */
export async function refreshFx(db: Db): Promise<{ fetched: number }> {
  const currencies = (db.prepare(`SELECT currency FROM transactions UNION SELECT currency FROM trades UNION SELECT currency FROM physical_assets`).all() as { currency: string }[])
    .map((r) => r.currency).filter((c) => c !== 'EUR');
  if (currencies.length === 0) return { fetched: 0 };
  // Back to the oldest booking, trade or metal purchase: the summary converts those into one currency.
  const oldest = (db.prepare(`SELECT min(d) AS d FROM (SELECT min(booked_on) AS d FROM transactions UNION ALL SELECT min(substr(occurred_at, 1, 10)) FROM trades
    UNION ALL SELECT min(bought_on) FROM physical_assets)`).get() as { d: string | null }).d;
  if (!oldest) return { fetched: 0 };
  const today = day(new Date());
  const put = db.prepare('INSERT OR REPLACE INTO fx_rates (day, currency, per_eur) VALUES (?, ?, ?)');
  let fetched = 0;
  for (const c of currencies) {
    if (!/^[A-Z]{3}$/.test(c)) continue;
    const have = db.prepare('SELECT min(day) AS lo, max(day) AS hi FROM fx_rates WHERE currency = ?').get(c) as { lo: string | null; hi: string | null };
    const want = addDays(oldest, -7);
    const ranges: [string, string][] = have.lo && have.hi
      ? [...(want < have.lo ? [[want, addDays(have.lo, -1)] as [string, string]] : []), ...(have.hi < today ? [[addDays(have.hi, 1), today] as [string, string]] : [])]
      : [[want, today]];
    for (const [from, to] of ranges) {
      if (from > to) continue;
      const res = await fetch(`${apiBase()}/D.${c}.EUR.SP00.A?startPeriod=${from}&endPeriod=${to}&format=csvdata`, { signal: AbortSignal.timeout(20_000) });
      if (res.status === 404) continue; // no observations in this range (weekend, holiday) or a currency the ECB does not publish
      if (!res.ok) throw new Error(`ECB exchange rates: HTTP ${res.status}`);
      const rows = parseEcbCsv(await res.text());
      db.transaction(() => { for (const [d, r] of rows) put.run(d, c, r); })();
      fetched += rows.length;
    }
  }
  return { fetched };
}

/** After new bookings: fetch missing rates, then pair transfers again (between currencies too). Rates failing is not fatal. */
export async function refreshFxAndPair(db: Db): Promise<{ transfers: number; fxError?: string }> {
  let fxError: string | undefined;
  try { await refreshFx(db); } catch (e) {
    const why = (e as Error).name === 'TimeoutError' ? 'the European Central Bank did not answer in time' : (e as Error).message;
    fxError = `Your bookings are complete, but the exchange rates were not updated: ${why}. The next sync tries again.`;
  }
  return { transfers: db.transaction(() => detectTransfers(db))(), ...(fxError ? { fxError } : {}) };
}

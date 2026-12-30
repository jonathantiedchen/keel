// Fund reports by ISIN from fundfactsapi.com, with the person's own key: cost, risk class, holdings and official documents.
// Only the ISIN or the words of a search are sent, and only when the person asks. Reports are kept in settings, so opening one again costs no lookup.
import { z } from 'zod';
import type { Db } from '../core/db.ts';
import { getSetting, putSetting } from '../ai/client.ts';
import { UserError } from './enablebanking.ts';

const apiBase = () => process.env.KEEL_FUNDFACTS_API ?? 'https://fundfactsapi.com/api/v1';
const KEY = 'fundfacts_key';
const LEFT = 'fundfacts_left';
const REPORT = 'fund_report:';

export const isinSchema = z.string().trim().toUpperCase().regex(/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/, 'An ISIN has 12 characters, such as IE00B4L5Y983.');

export interface Share { name: string; weight: number }
export interface FundReport {
  isin: string; name: string; fetchedAt: string;
  asOf: string | null; // the day of the fund's own figures
  cost: string | null; risk: number | null; index: string | null; goal: string | null; distribution: string | null; size: string | null;
  swap: boolean; // it holds other shares and swaps their return for the index's: holdings are then those of the index, if known
  holdings: Share[]; countries: Share[]; sectors: Share[];
  documents: { label: string; url: string }[];
}
export interface FundStatus { keyHint: string | null; left: { remaining: number; limit: number } | null; reports: FundReport[] }

// Every field may be missing or empty for some fund, and one odd field must not cost the whole report.
const text = z.string().trim().min(1).max(2000).nullable().catch(null).default(null);
const link = z.url({ protocol: /^https$/ }).nullable().catch(null).default(null);
const shares = (label: 'name' | 'label') => z.array(z.unknown()).catch([]).default([]).transform((rows) => rows.flatMap((r) => {
  const p = z.object({ [label]: z.string().trim().min(1).max(200), weight: z.number() }).safeParse(r);
  return p.success ? [{ name: p.data[label] as string, weight: p.data.weight as number }] : [];
}).slice(0, 10));
const answer = z.object({
  name: z.string().trim().min(1).max(300),
  data: z.object({
    dataAsOf: text, riskRating: z.number().int().min(1).max(7).nullable().catch(null).default(null), benchmarkName: text, investmentObjective: text,
    headlineMetrics: z.object({ ter: text, aum: text }).catch({ ter: null, aum: null }), keyFacts: z.object({ distribution: text }).catch({ distribution: null }),
    holdingsBasis: text, topHoldings: shares('name'), indexTopHoldings: shares('name'), geography: shares('label'), sector: shares('label'),
    documents: z.object({ kid: link, factsheet: link, productPage: link }).catch({ kid: null, factsheet: null, productPage: null }),
  }),
});

export function readReport(body: unknown, isin: string, fetchedAt: string): FundReport {
  const parsed = answer.safeParse(body);
  if (!parsed.success) throw new UserError('FundFacts sent an answer Keel cannot read. Try again later.');
  const { name, data: d } = parsed.data;
  const swap = d.holdingsBasis === 'substituteBasket';
  const docs: [string, string | null][] = [['Key information document', d.documents.kid], ['Factsheet', d.documents.factsheet], ['Fund page', d.documents.productPage]];
  return {
    isin, name, fetchedAt, asOf: d.dataAsOf, cost: d.headlineMetrics.ter, risk: d.riskRating, index: d.benchmarkName, goal: d.investmentObjective,
    distribution: d.keyFacts.distribution, size: d.headlineMetrics.aum, swap, holdings: swap ? d.indexTopHoldings : d.topHoldings,
    countries: d.geography, sectors: d.sector, documents: docs.flatMap(([label, url]) => (url ? [{ label, url }] : [])),
  };
}

export function fundStatus(db: Db): FundStatus {
  const key = getSetting(db, KEY);
  const left = JSON.parse(getSetting(db, LEFT) ?? 'null') as { remaining: number; limit: number; resetAt: number } | null;
  const rows = db.prepare('SELECT value FROM settings WHERE substr(key, 1, ?) = ?').all(REPORT.length, REPORT) as { value: string }[];
  return {
    keyHint: key ? `…${key.slice(-4)}` : null,
    left: left && left.resetAt * 1000 > Date.now() ? { remaining: left.remaining, limit: left.limit } : null, // a new month starts full
    reports: rows.map((r) => JSON.parse(r.value) as FundReport).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

async function call(db: Db, key: string, path: string, timeout: number): Promise<unknown> {
  let res: Response;
  try { res = await fetch(apiBase() + path, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(timeout) }); }
  catch (e) { throw new UserError((e as Error).name === 'TimeoutError' ? 'FundFacts is still reading this fund. Try again in a few minutes.' : 'FundFacts cannot be reached. Check your internet connection.'); }
  const [remaining, limit, resetAt] = ['Remaining', 'Limit', 'Reset'].map((h) => Number(res.headers.get(`X-RateLimit-${h}`) ?? NaN)) as [number, number, number];
  if ([remaining, limit, resetAt].every(Number.isFinite)) putSetting(db, LEFT, JSON.stringify({ remaining, limit, resetAt }));
  const body = await res.json().catch(() => null) as { error?: { message?: string; reason?: string } } | null;
  if (res.ok) return body;
  const { message, reason } = body?.error ?? {};
  if (res.status === 401) throw new UserError('FundFacts did not accept this key. Copy it again from your FundFacts dashboard.');
  if (reason === 'not_a_fund') throw new UserError('This is not a fund, for example a single share or a coin. FundFacts only knows funds and ETFs.');
  if (reason === 'quota_exhausted') throw new UserError('Your FundFacts lookups for this month are used up. Funds you looked up before still open.');
  if (res.status === 429) throw new UserError('Too many lookups at once. Try again in a minute.');
  if (res.status === 404) throw new UserError(`FundFacts has no data for this fund.${message ? ` It said: “${message.slice(0, 300)}”` : ''}`);
  throw new UserError(`FundFacts answered HTTP ${res.status}. Try again later.`);
}

/** Asks for the account first, which costs no lookup, so a wrong key is never saved. */
export async function saveFundKey(db: Db, key: string): Promise<void> {
  await call(db, key, '/me', 20_000);
  putSetting(db, KEY, key);
}

/** The reports go with the key: they came from that account. */
export function removeFundKey(db: Db): void {
  db.prepare('DELETE FROM settings WHERE key IN (?, ?) OR substr(key, 1, ?) = ?').run(KEY, LEFT, REPORT.length, REPORT);
}

const running = new Map<string, Promise<FundReport>>();
/** One lookup. A fund nobody asked for lately takes them up to three minutes; asking twice meanwhile would count twice. */
export function lookUpFund(db: Db, isin: string): Promise<FundReport> {
  const key = getSetting(db, KEY);
  if (!key) throw new UserError('Add your FundFacts key first.');
  const before = running.get(isin);
  if (before) return before;
  const work = (async () => {
    const report = readReport(await call(db, key, `/funds/${isin}`, 290_000), isin, new Date().toISOString());
    if (getSetting(db, KEY) === key) putSetting(db, REPORT + isin, JSON.stringify(report));
    return report;
  })().finally(() => running.delete(isin));
  running.set(isin, work);
  return work;
}

/** Finds funds by name, ticker, WKN or index. Costs no lookup. */
export async function searchFunds(db: Db, query: string): Promise<{ isin: string; name: string; issuer: string | null; currency: string | null; distribution: string | null }[]> {
  const key = getSetting(db, KEY);
  if (!key) throw new UserError('No FundFacts key yet. The person can add one on Holdings, under “Look up a fund”.');
  const hit = z.object({ isin: isinSchema, name: z.string().trim().min(1).max(300), issuer: text, currency: text, income: text });
  const body = z.object({ results: z.array(z.unknown()) }).safeParse(await call(db, key, `/search?q=${encodeURIComponent(query)}`, 20_000));
  if (!body.success) throw new UserError('FundFacts sent an answer Keel cannot read. Try again later.');
  return body.data.results.flatMap((r) => { const h = hit.safeParse(r); return h.success ? [h.data] : []; }).slice(0, 15)
    .map(({ income, ...h }) => ({ ...h, distribution: income }));
}

/** Issuers write one company in many ways ("NVIDIA CORP", "Nvidia Corporation", "Alphabet Inc. Class A"): reduced to what they share. */
export const company = (name: string) => name.toLowerCase().replace(/\s[-/(].*$/, '').replace(/\b(\p{L})[./](?=\p{L}\b)/gu, '$1').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\bcl(ass)? [a-z]\b/g, '')
  .split(' ').filter((w) => w && !/^(the|com|inc|corp|corporation|co|company|ltd|limited|plc|ag|kgaa|nv|sa|se|spa|as|asa|ab|oyj|reg|holdings?|group)$/.test(w)).join(' ');

/** How much two funds hold in common, from the holdings each lists. Those are the largest ones only, so the real overlap is at least this. */
export function overlap(a: FundReport, b: FundReport) {
  const sum = (r: FundReport) => { const m = new Map<string, Share>(); for (const h of r.holdings) { const k = company(h.name) || h.name; m.set(k, { name: m.get(k)?.name ?? h.name, weight: (m.get(k)?.weight ?? 0) + h.weight }); } return m; };
  const x = sum(a), y = sum(b);
  const shared = [...x].flatMap(([k, h]) => (y.has(k) ? [{ name: h.name, weight: Math.min(h.weight, y.get(k)!.weight) }] : []));
  const total = (rows: Share[]) => rows.reduce((t, h) => t + h.weight, 0);
  return { atLeast: total(shared), companies: shared.map((h) => h.name), listed: [total(a.holdings), total(b.holdings)] as [number, number] };
}

export function removeReport(db: Db, isin: string): void {
  db.prepare('DELETE FROM settings WHERE key = ?').run(REPORT + isin);
}

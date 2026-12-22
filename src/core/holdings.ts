// Securities: trades from a pytr export (Trade Republic), positions at average cost, and trading activity per month.
// pytr is an unofficial Trade Republic client; its `export_transactions --format json --lang en` writes one JSON object per line.
import type { Db } from './db.ts';
import { minorDigits } from './money.ts';
import { included } from './excluded.ts';

export type TradeType = 'buy' | 'sell' | 'dividend' | 'split' | 'swap' | 'spinoff' | 'transfer_in' | 'transfer_out' | 'other';

export interface TradeRow {
  occurredAt: string; type: TradeType; isin: string; name: string;
  sharesNano: number; amount: number; fees: number; taxes: number; currency: string;
  ref?: string; // the source's own id for the trade, when it has one
}

const NANO = 1_000_000_000;
/** Ref prefix of the trades a connected provider's balance adds or takes away (linked.ts). */
export const BALANCE_REF = 'balance:';

// pytr's English type names. Cash-only types (deposits, card payments, interest) come in through the bank sync instead.
const TYPES: Record<string, TradeType | 'cash'> = {
  buy: 'buy', sell: 'sell', dividend: 'dividend', split: 'split', swap: 'swap', spinoff: 'spinoff',
  'transfer (inbound)': 'transfer_in', 'transfer (outbound)': 'transfer_out',
  deposit: 'cash', removal: 'cash', interest: 'cash', 'interest charge': 'cash', fees: 'other', 'fees refund': 'other',
  taxes: 'other', 'tax refund': 'other', 'card payment': 'cash', 'atm withdrawal': 'cash', 'card fee': 'cash', 'card refund': 'cash',
};

/** Tells a pytr JSON export apart from a bank CSV. */
export const isPytrExport = (text: string) => text.trimStart().startsWith('{');

export function readPytrExport(text: string, currency: string): { rows: TradeRow[]; skipped: number; errors: { line: number; message: string }[] } {
  const scale = 10 ** minorDigits(currency);
  const money = (v: unknown) => (typeof v === 'number' ? Math.abs(Math.round(v * scale)) : 0);
  const rows: TradeRow[] = [];
  const errors: { line: number; message: string }[] = [];
  let skipped = 0;
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    const line = i + 1;
    let o: Record<string, unknown>;
    try {
      o = Object.fromEntries(Object.entries(JSON.parse(raw) as object).map(([k, v]) => [k.toLowerCase(), v]));
    } catch {
      errors.push({ line, message: 'not JSON' });
      return;
    }
    const typeName = String(o.type ?? '').toLowerCase();
    const type = TYPES[typeName];
    if (!type) {
      errors.push({ line, message: `unknown type "${o.type}" (export with --lang en)` });
      return;
    }
    const isin = typeof o.isin === 'string' ? o.isin.trim().toUpperCase() : '';
    if (type === 'cash' || !isin) { skipped++; return; }
    const date = typeof o.date === 'string' ? o.date : '';
    if (!/^\d{4}-\d{2}-\d{2}/.test(date) || Number.isNaN(Date.parse(date.slice(0, 10)))) {
      errors.push({ line, message: `bad date "${date}"` });
      return;
    }
    rows.push({
      occurredAt: date, type, isin, name: typeof o.note === 'string' ? o.note.trim() : '',
      sharesNano: typeof o.shares === 'number' ? Math.abs(Math.round(o.shares * NANO)) : 0,
      amount: typeof o.value === 'number' && o.value < 0 ? -money(o.value) : money(o.value),
      fees: money(o.fees), taxes: money(o.taxes), currency,
    });
  });
  return { rows, skipped, errors };
}

/** Same row twice at the same second is a real second trade, so the fingerprint carries an occurrence number. */
export function importTrades(db: Db, accountId: number, rows: TradeRow[]): { inserted: number; duplicates: number } {
  return db.transaction(() => {
    if (!db.prepare('SELECT 1 FROM accounts WHERE id = ?').get(accountId)) throw new Error(`No account ${accountId}`);
    const insert = db.prepare(`INSERT OR IGNORE INTO trades (account_id, occurred_at, type, isin, name, shares_nano, amount_minor, fees_minor, taxes_minor, currency, fingerprint)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const seen = new Map<string, number>();
    let inserted = 0;
    for (const r of rows) {
      const base = [r.occurredAt, r.type, r.isin, r.amount, r.sharesNano].join('\u001f');
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      const fingerprint = r.ref ? `ref\u001f${r.ref}` : `${base}\u001f${n}`;
      inserted += insert.run(accountId, r.occurredAt, r.type, r.isin, r.name, r.sharesNano, r.amount, r.fees, r.taxes, r.currency, fingerprint).changes;
    }
    return { inserted, duplicates: rows.length - inserted };
  })();
}

/** Exact decimal string for a share count in billionths. */
export function sharesToDecimal(nano: number): string {
  const sign = nano < 0 ? '-' : '';
  const abs = Math.abs(nano);
  const frac = String(abs % NANO).padStart(9, '0').replace(/0+$/, '');
  return `${sign}${Math.floor(abs / NANO)}${frac ? `.${frac}` : ''}`;
}

export interface Position {
  isin: string; name: string; currency: string; sharesNano: number; shares: string;
  invested: number; // cost of the shares still held, average-cost method, fees included
  realised: number; // sale proceeds minus the cost of the shares sold
  dividends: number; trades: number; firstTrade: string; lastTrade: string;
  needsCheck: boolean; // a split, swap, spin-off or transfer happened: share counts may be off
  value: number | null; quotedAt: string | null; // latest market value, when a source provides one
  dayGain: number | null; dayStart: number | null; // whole-position change since the previous close, and the value it started the day at
  lots: Lot[]; // the buys still held, oldest first: sales take shares from the oldest buy (first in, first out, as German tax does)
}

/** What is left of one buy: its shares still held and their share of what that buy cost, fees included. */
export interface Lot { boughtAt: string; sharesNano: number; shares: string; cost: number }

export function positions(db: Db): Position[] {
  return walk(db).positions;
}

/** Every trade in order, once: the positions they add up to and, per sale, what the sold shares cost (average cost). */
function walk(db: Db): { positions: Position[]; sales: Map<number, number> } {
  const rows = db.prepare(`SELECT id, isin, name, type, shares_nano AS sharesNano, amount_minor AS amount, currency, occurred_at AS occurredAt, fingerprint
    FROM trades t WHERE ${included()} ORDER BY isin, currency, occurred_at, id`).all() as { id: number; isin: string; name: string; type: TradeType; sharesNano: number; amount: number; currency: string; occurredAt: string; fingerprint: string }[];
  const out = new Map<string, Position>();
  const sales = new Map<number, number>();
  for (const t of rows) {
    const key = `${t.isin}|${t.currency}`;
    let p = out.get(key);
    if (!p) {
      p = { isin: t.isin, name: '', currency: t.currency, sharesNano: 0, shares: '0', invested: 0, realised: 0, dividends: 0, trades: 0, firstTrade: t.occurredAt, lastTrade: t.occurredAt, needsCheck: false, value: null, quotedAt: null, dayGain: null, dayStart: null, lots: [] };
      out.set(key, p);
    }
    if (t.name) p.name = t.name;
    p.lastTrade = t.occurredAt;
    if (t.type === 'buy' || t.type === 'transfer_in') {
      p.sharesNano += t.sharesNano;
      p.invested += Math.abs(t.amount);
      p.trades++;
      if (t.sharesNano > 0) p.lots.push({ boughtAt: t.occurredAt, sharesNano: t.sharesNano, shares: '', cost: Math.abs(t.amount) });
    } else if (t.type === 'sell' || t.type === 'transfer_out') {
      // BigInt: cost × shares can pass 2^53.
      const sold = Math.min(t.sharesNano, p.sharesNano);
      for (let left = sold; left > 0 && p.lots.length;) {
        const lot = p.lots[0]!;
        const take = Math.min(left, lot.sharesNano);
        lot.cost -= Number((BigInt(lot.cost) * BigInt(take)) / BigInt(lot.sharesNano));
        lot.sharesNano -= take;
        left -= take;
        if (lot.sharesNano === 0) p.lots.shift();
      }
      const cost = p.sharesNano > 0 ? Number((BigInt(p.invested) * BigInt(sold)) / BigInt(p.sharesNano)) : 0;
      p.invested -= cost;
      p.sharesNano -= sold;
      if (t.type === 'sell') { p.realised += Math.abs(t.amount) - cost; sales.set(t.id, cost); }
      p.trades++;
      if (sold < t.sharesNano) p.needsCheck = true; // sold more than we know was bought
    } else if (t.type === 'dividend') {
      p.dividends += t.amount;
    }
    // A balance correction from a connected provider (see linked.ts) sets the count the provider reports: nothing to check.
    if ((t.type === 'split' || t.type === 'swap' || t.type === 'spinoff' || t.type.startsWith('transfer')) && !t.fingerprint.startsWith(`ref\u001f${BALANCE_REF}`)) p.needsCheck = true;
  }
  const mv = db.prepare(`SELECT sum(value_minor) AS value, max(quoted_at) AS quotedAt, sum(day_gain_minor) AS dayGain, sum(day_start_minor) AS dayStart
    FROM market_values WHERE asset = ? AND currency = ?`); // every source holding it, e.g. a coin on an exchange and in a wallet
  // shortcut: market values are per asset, not per account; an asset held in both an included and an excluded account is valued with both. Split by source when that happens.
  const list = [...out.values()]
    .map((p) => {
      const m = mv.get(p.isin, p.currency) as { value: number; quotedAt: string | null; dayGain: number | null; dayStart: number | null } | undefined;
      return { ...p, shares: sharesToDecimal(p.sharesNano), lots: p.lots.map((l) => ({ ...l, shares: sharesToDecimal(l.sharesNano) })), value: m?.value ?? null, quotedAt: m?.quotedAt ?? null, dayGain: m?.dayGain ?? null, dayStart: m?.dayStart ?? null };
    })
    .sort((a, b) => b.invested - a.invested || a.name.localeCompare(b.name));
  return { positions: list, sales };
}

export interface ActivityMonth { month: string; currency: string; bought: number; sold: number; dividends: number; buys: number; sells: number; fees: number }

/** Trading behaviour per month: how much went into and came out of securities. */
export function tradingActivity(db: Db, fromMonth: string, toMonth: string): ActivityMonth[] {
  return db.prepare(`SELECT substr(occurred_at, 1, 7) AS month, currency,
      sum(CASE WHEN type = 'buy' THEN abs(amount_minor) ELSE 0 END) AS bought,
      sum(CASE WHEN type = 'sell' THEN abs(amount_minor) ELSE 0 END) AS sold,
      sum(CASE WHEN type = 'dividend' THEN amount_minor ELSE 0 END) AS dividends,
      sum(type = 'buy') AS buys, sum(type = 'sell') AS sells,
      sum(CASE WHEN type IN ('buy', 'sell') THEN fees_minor ELSE 0 END) AS fees
    FROM trades t WHERE ${included()} AND substr(occurred_at, 1, 7) BETWEEN ? AND ?
    GROUP BY month, currency ORDER BY month, currency`).all(fromMonth, toMonth) as ActivityMonth[];
}

export interface Trade {
  id: number; accountName: string; occurredAt: string; type: TradeType; isin: string; name: string; shares: string; amount: number; fees: number; taxes: number; currency: string;
  cost: number | null; // sales only: what the sold shares cost (average cost, fees included); profit is amount minus cost
}

export function listTrades(db: Db, f: { isin?: string; from?: string; to?: string; limit?: number } = {}): Trade[] {
  const where: string[] = [included()];
  const args: (string | number)[] = [];
  if (f.isin) { where.push('t.isin = ?'); args.push(f.isin.toUpperCase()); }
  if (f.from) { where.push('t.occurred_at >= ?'); args.push(f.from); }
  if (f.to) { where.push('substr(t.occurred_at, 1, 10) <= ?'); args.push(f.to); }
  const rows = db.prepare(`SELECT t.id, a.name AS accountName, t.occurred_at AS occurredAt, t.type, t.isin, t.name, t.shares_nano AS sharesNano,
      t.amount_minor AS amount, t.fees_minor AS fees, t.taxes_minor AS taxes, t.currency
    FROM trades t JOIN accounts a ON a.id = t.account_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY t.occurred_at DESC, t.id DESC LIMIT ?`).all(...args, Math.min(Math.max(f.limit ?? 100, 1), 500)) as (Omit<Trade, 'shares' | 'cost'> & { sharesNano: number })[];
  const sales = rows.some((t) => t.type === 'sell') ? walk(db).sales : new Map<number, number>();
  return rows.map(({ sharesNano, ...t }) => ({ ...t, shares: sharesToDecimal(sharesNano), cost: sales.get(t.id) ?? null }));
}

export interface PortfolioSummary {
  currency: string;
  value: number | null; // null when an open position has no market value yet
  invested: number; // cost of what is still held
  unrealised: number | null;
  realised: number;
  dividends: number;
  netInvested: number; // all buys minus all sale proceeds: the money that is still in securities
  totalReturn: number | null; // unrealised + realised + dividends
  totalReturnRate: number | null; // simple, not time-weighted: totalReturn / netInvested
}

/** Everything a position list adds up to, per currency. Open positions without a price make value and return unknown. */
export function portfolioSummary(list: Position[]): PortfolioSummary[] {
  const by = new Map<string, PortfolioSummary>();
  for (const p of list) {
    const s = by.get(p.currency) ?? { currency: p.currency, value: 0, invested: 0, unrealised: 0, realised: 0, dividends: 0, netInvested: 0, totalReturn: 0, totalReturnRate: null };
    s.invested += p.invested;
    s.realised += p.realised;
    s.dividends += p.dividends;
    if (p.sharesNano > 0) s.value = p.value === null || s.value === null ? null : s.value + p.value;
    by.set(p.currency, s);
  }
  return [...by.values()].map((s) => {
    const unrealised = s.value === null ? null : s.value - s.invested;
    const totalReturn = unrealised === null ? null : unrealised + s.realised + s.dividends;
    const netInvested = s.invested - s.realised;
    return { ...s, unrealised, netInvested, totalReturn, totalReturnRate: totalReturn !== null && netInvested > 0 ? totalReturn / netInvested : null };
  });
}

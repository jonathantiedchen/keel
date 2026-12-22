// Net worth: what you own right now, in one currency. Cash = the latest balance each bank reports; investments = the
// market value of securities and coins held (Parqet and connected brokers, exchanges and wallets); metals = physical gold and silver at spot;
// other = property, vehicles and pensions valued by hand; debts = what you owe, subtracted. Other currencies are converted
// at the latest ECB rate and marked approx.
import type { Db } from './db.ts';
import { fxConverter } from './fxrates.ts';
import { positions } from './holdings.ts';
import { isDebt, listManual } from './manual.ts';
import { listPhysical } from './physical.ts';
import { mainCurrency } from './summary.ts';
import { EXCLUDED } from './excluded.ts';

export interface WorthItem { name: string; amount: number; currency: string; value: number | null; at: string | null; kind?: string } // kind: for items valued by hand
export interface NetWorth {
  currency: string; total: number; approx: boolean;
  cash: { total: number; items: WorthItem[] };
  investments: { total: number; items: WorthItem[] };
  metals: { total: number; items: WorthItem[] };
  other: { total: number; items: WorthItem[] };
  debts: { total: number; items: WorthItem[] }; // positive amounts owed
  noBalance: string[]; // accounts the bank has not reported a balance for (yet)
}

export function netWorth(db: Db, currency?: string): NetWorth {
  const today = new Date().toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const base = currency ?? mainCurrency(db, `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`, month);
  const fx = fxConverter(db);
  let approx = false;
  const value = (amount: number, cur: string): number | null => {
    if (cur === base) return amount;
    const v = fx(amount, cur, base, today);
    if (v === null) return null;
    approx = true;
    return Math.round(v);
  };
  const sum = (items: WorthItem[]) => items.reduce((n, i) => n + (i.value ?? 0), 0);

  // Bank and broker cash accounts; a Parqet portfolio's account and a crypto wallet hold no cash of their own.
  const accounts = db.prepare(`SELECT name, balance_minor AS amount, balance_currency AS currency, balance_at AS at FROM accounts
    WHERE id NOT IN ${EXCLUDED} AND (external_hash IS NULL OR (external_hash NOT LIKE 'parqet' || char(31) || '%' AND external_hash NOT LIKE 'bitcoin' || char(31) || '%'
      AND external_hash NOT LIKE 'ethereum' || char(31) || '%')) ORDER BY name`).all() as { name: string; amount: number | null; currency: string | null; at: string | null }[];
  const cash: WorthItem[] = accounts.filter((a) => a.amount !== null && a.currency).map((a) => ({ name: a.name, amount: a.amount!, currency: a.currency!, at: a.at, value: value(a.amount!, a.currency!) }));
  const noBalance = accounts.filter((a) => a.amount === null).map((a) => a.name);

  const byCur = new Map<string, number>();
  for (const p of positions(db)) if (p.sharesNano > 0 && p.value !== null) byCur.set(p.currency, (byCur.get(p.currency) ?? 0) + p.value);
  const investments: WorthItem[] = [...byCur].map(([cur, amount]) => ({ name: 'Securities', amount, currency: cur, at: null, value: value(amount, cur) }));

  const metals: WorthItem[] = listPhysical(db).filter((m) => m.value !== null).map((m) => ({ name: m.name, amount: m.value!, currency: m.currency, at: m.priceAsOf, value: value(m.value!, m.currency) }));

  const manual = listManual(db).map((x) => ({ debt: isDebt(x.kind), item: { name: x.name, kind: x.kind, amount: x.value, currency: x.currency, at: x.asOf, value: value(x.value, x.currency) } }));
  const other = manual.filter((x) => !x.debt).map((x) => x.item), debts = manual.filter((x) => x.debt).map((x) => x.item);

  const c = sum(cash), i = sum(investments), m = sum(metals), o = sum(other), d = sum(debts);
  return { currency: base, total: c + i + m + o - d, approx, cash: { total: c, items: cash }, investments: { total: i, items: investments }, metals: { total: m, items: metals },
    other: { total: o, items: other }, debts: { total: d, items: debts }, noBalance };
}

/** Stores today's net worth (replacing an earlier figure from today), so it can be charted over time. */
export function recordNetWorth(db: Db, day = new Date().toISOString().slice(0, 10)): void {
  const w = netWorth(db);
  db.prepare(`INSERT OR REPLACE INTO net_worth_history (day, currency, total_minor, cash_minor, investments_minor, metals_minor, other_minor, debts_minor, approx)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(day, w.currency, w.total, w.cash.total, w.investments.total, w.metals.total, w.other.total, w.debts.total, w.approx ? 1 : 0);
}

export interface WorthDay { day: string; currency: string; total: number; cash: number; investments: number; metals: number; other: number; debts: number; approx: boolean }
export function netWorthHistory(db: Db): WorthDay[] {
  return (db.prepare(`SELECT day, currency, total_minor AS total, cash_minor AS cash, investments_minor AS investments, metals_minor AS metals,
    other_minor AS other, debts_minor AS debts, approx FROM net_worth_history ORDER BY day`).all() as (Omit<WorthDay, 'approx'> & { approx: number })[]).map((r) => ({ ...r, approx: r.approx === 1 }));
}

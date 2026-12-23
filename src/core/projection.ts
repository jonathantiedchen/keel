// Net worth projection: pure arithmetic with no imports, so the browser runs the same code as the server and tests.
// Two pots: what grows with the market (securities, metals, pensions) and what does not (cash, property, minus debts).
// Every amount in minor units of one currency, before inflation and tax.

export interface Assumptions {
  saved: number; // left over each month (income minus spending)
  invested: number; // of which put into the growing pot each month
  rate: number; // yearly return on the growing pot, 0.05 = 5 %
  years: number;
  oneOff: { amount: number; year: number } | null; // e.g. -2_000_000 in year 3 for a car; taken from cash
}
export interface Start { growing: number; flat: number }
export interface YearPoint { year: number; total: number; growing: number }

export function project(start: Start, a: Assumptions): YearPoint[] {
  const r = (1 + a.rate) ** (1 / 12) - 1;
  let growing = start.growing, flat = start.flat;
  const out: YearPoint[] = [{ year: 0, total: Math.round(growing + flat), growing: Math.round(growing) }];
  for (let m = 1; m <= a.years * 12; m++) {
    growing = growing * (1 + r) + a.invested;
    flat += a.saved - a.invested;
    if (a.oneOff && m === Math.max(1, Math.round(a.oneOff.year * 12))) flat += a.oneOff.amount;
    if (m % 12 === 0) out.push({ year: m / 12, total: Math.round(growing + flat), growing: Math.round(growing) });
  }
  return out;
}

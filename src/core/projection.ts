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

// Savings by age, a widely used rule of thumb (Fidelity): how many times your yearly income you have set aside by an age,
// counting everything you own. Between the points it is interpolated; from 22 it starts at zero.
const BY_AGE: [age: number, times: number][] = [[22, 0], [30, 1], [35, 2], [40, 3], [45, 4], [50, 6], [55, 7], [60, 8], [67, 10]];
export const BENCHMARK_AGES = BY_AGE.slice(1).map(([age]) => age);
export const SAVINGS_RATE_GUIDE = 0.15; // the same guideline: save about 15 % of income

export function benchmarkMultiple(age: number): number {
  if (age <= BY_AGE[0]![0]) return 0;
  for (let i = 1; i < BY_AGE.length; i++) {
    const [a1, t1] = BY_AGE[i]!, [a0, t0] = BY_AGE[i - 1]!;
    if (age <= a1) return t0 + ((t1 - t0) * (age - a0)) / (a1 - a0);
  }
  return BY_AGE.at(-1)![1];
}

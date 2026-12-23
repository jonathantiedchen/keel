// The MCP tools for budget, goals and regular payments: read-only, with the figures the app shows on those pages.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { budgetToChange, reviewBudget } from '../core/budget.ts';
import type { Db } from '../core/db.ts';
import { goalPace, listGoals } from '../core/goals.ts';
import { listCategories } from '../core/ledger.ts';
import { toDecimal } from '../core/money.ts';
import { recurring } from '../core/recurring.ts';
import { monthOf, monthStartDay } from '../core/summary.ts';

const reply = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 1) }] });
const readOnly = { readOnlyHint: true, openWorldHint: false };

export function registerPlanning(server: McpServer, db: Db): void {
  server.registerTool('budget', {
    title: 'Budget',
    description: 'The budget of one month (this month unless given), planned against actual: income, each line with what is left (negative: over plan), totals over all lines, and spending no line counts, per category. Lines with countsTransfers are money moved or invested, not spending. ambiguousBookings match several lines and count in none; bookingsWithoutRate have no exchange rate and are left out. planSaved false: that month has no budget of its own; latestSavedMonth is the newest earlier month that has one, or null.',
    inputSchema: { month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().describe('YYYY-MM') },
    annotations: readOnly,
  }, async ({ month = monthOf(new Date().toISOString().slice(0, 10), monthStartDay(db)) }) => {
    const b = reviewBudget(db, month), d = (n: number) => toDecimal(n, b.plan.currency);
    // Without a saved plan the app shows an example, which is not the person's budget.
    if (!b.saved) return reply({ month, planSaved: false, latestSavedMonth: budgetToChange(db, month)?.from ?? null });
    const category = new Map(listCategories(db).map((c) => [c.id, c.name]));
    const planned = b.items.reduce((n, i) => n + i.amount, 0), actual = b.items.reduce((n, i) => n + i.actual, 0);
    return reply({
      month, from: b.from, to: b.to, planSaved: true, currency: b.plan.currency,
      income: { planned: d(b.plan.income), actual: d(b.income) },
      allLines: { planned: d(planned), actual: d(actual), left: d(planned - actual) },
      incomeNotPlanned: d(b.plan.income - planned),
      lines: b.items.map((i) => ({ line: i.name, group: i.group, category: i.categoryId === null ? null : category.get(i.categoryId) ?? null, planned: d(i.amount), actual: d(i.actual), left: d(i.amount - i.actual), bookings: i.matches, countsTransfers: i.transfer })),
      inNoLine: { total: d(b.unmatched), byCategory: b.unmatchedByCategory.map((c) => ({ category: c.name, amount: d(c.amount) })) },
      ambiguousBookings: b.ambiguous, bookingsWithoutRate: b.missingRates,
    });
  });

  server.registerTool('list_goals', {
    title: 'List savings goals',
    description: 'Open savings goals: target, put aside, still to go, and the account the money is on. Put aside is part of that account\'s balance, never extra money. wholeAccount: the goal follows the account\'s balance; otherwise the user confirmed the amount on asOf. perMonth is the pace so far and reachBy the month it gets there at that pace; both null when it is too early to tell, reachBy also null when it is reached or not growing.',
    annotations: readOnly,
  }, async () => {
    const pace = goalPace(db);
    return reply(listGoals(db).filter((g) => !g.archived).map((g) => ({
      goal: g.name, account: g.accountName, wholeAccount: !!g.wholeAccount, currency: g.currency,
      target: toDecimal(g.target, g.currency), putAside: toDecimal(g.reserved, g.currency), toGo: toDecimal(Math.max(0, g.target - g.reserved), g.currency), asOf: g.confirmedOn,
      perMonth: pace[g.id] ? toDecimal(pace[g.id]!.perMonth, g.currency) : null, reachBy: pace[g.id]?.reachBy ?? null,
    })));
  });

  server.registerTool('list_regular_payments', {
    title: 'List regular payments',
    description: 'Payments and income that come back on a steady rhythm (weekly, monthly, quarterly, yearly), found in the bookings of the last 15 months; negative is money out. perMonth spreads the latest amount over a month; totalsPerMonth adds that up per currency. next is an estimate and may be in the past when the booking is late. before is the amount until a price change in the last three months, else null.',
    annotations: readOnly,
  }, async () => {
    const all = recurring(db);
    const sum = (currency: string, sign: 1 | -1) => toDecimal(all.filter((r) => r.currency === currency && Math.sign(r.monthly) === sign).reduce((n, r) => n + r.monthly, 0), currency);
    return reply({
      totalsPerMonth: [...new Set(all.map((r) => r.currency))].map((currency) => ({ currency, out: sum(currency, -1), in: sum(currency, 1) })),
      payments: all.map((r) => ({
        name: r.name, category: r.category, every: r.cadence, amount: toDecimal(r.amount, r.currency), currency: r.currency, perMonth: toDecimal(r.monthly, r.currency),
        times: r.count, last: r.last, next: r.next, before: r.previous === null ? null : toDecimal(r.previous, r.currency),
      })),
    });
  });
}

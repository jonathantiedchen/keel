// Keely in the website demo: there is no AI model, so her sample questions have prepared answers. The figures come from the
// demo's data as it is now, and the changes she proposes are real: a Yes applies them like in the app.
import type { Db } from '../../src/core/db.ts';
import { uncategorisedGroups } from '../../src/ai/categorise.ts';
import { proposals, type Proposal } from '../../src/ai/fixes.ts';
import { insightsFacts, writeInsights, type InsightsText } from '../../src/ai/insights.ts';
import { getBudget } from '../../src/core/budget.ts';
import { listGoals } from '../../src/core/goals.ts';
import { positions } from '../../src/core/holdings.ts';

interface Answer { text: string; lookups: { tool: string; query: string; from: string; to: string }[]; changes: Proposal[]; sources: [] }
type Part = Pick<Answer, 'text'> & Partial<Answer>;
const look = (tool: string, query = '', from = '', to = '') => ({ tool, query, from, to });
const PREPARED = 'This answer was prepared for the demo. In your own Keel, the AI model you choose writes it.';

const ANSWERS: Record<string, (db: Db, money: (minor: number) => string) => Part> = {
  'Where can I cut my wants?': (db, money) => {
    const facts = insightsFacts(db)!.spending, n = facts.months.length;
    const wants = ['Dining out', 'Shopping', 'Subscriptions', 'Leisure'].map((name) => ({ name, perMonth: (facts.totals[name] ?? 0) / n })).sort((a, b) => b.perMonth - a.perMonth);
    const month = new Date().toISOString().slice(0, 7), planned = getBudget(db, month).plan?.items.find((i) => i.name === 'Dining out')?.amount ?? 0;
    const dining = wants.find((w) => w.name === 'Dining out')!.perMonth, less = Math.round(planned * 0.8 / 500) * 500;
    return {
      lookups: [look('category_trend', '', facts.from, facts.to), look('budget_and_goals', '', month)],
      text: `Your wants cost about **${money(wants.reduce((sum, w) => sum + w.perMonth, 0))} a month** over the last ${n} months:\n\n${wants.map((w) => `- ${w.name}: ${money(w.perMonth)}`).join('\n')}\n\nDining out is the easiest to change, because it is many small payments. ${less > 0 && less < dining ? `With a budget of ${money(less)} you would keep about ${money(dining - less)} more each month.` : 'Your budget for it is already below what you usually spend.'}`,
      changes: less > 0 && less < dining ? proposals(db, [{ kind: 'set_budget_line', month, name: 'Dining out', amount: (less / 100).toFixed(2) }]) : [],
    };
  },
  'Is anything in the wrong category this month?': (db) => {
    const known: Record<string, string> = { 'Buchhandlung Eule': 'Shopping', 'Fahrrad Kontor': 'Transport', 'Blumen Iris': 'Gifts' };
    const open = uncategorisedGroups(db, undefined, true).filter((g) => known[g.label]);
    return {
      lookups: [look('search_transactions', 'uncategorised'), look('list_rules')],
      text: open.length ? `Nothing looks wrong, but ${open.length === 1 ? 'one shop has' : `${open.length} shops have`} no category yet:\n\n${open.map((g) => `- **${g.label}** looks like ${known[g.label]}`).join('\n')}\n\nA rule for each sorts the old bookings and the next ones.`
        : 'Nothing looks wrong: every shop has a category, and each one fits.',
      changes: proposals(db, open.map((g) => ({ kind: 'create_rule', field: 'counterparty', pattern: g.label, category: known[g.label] }))),
    };
  },
  'Which investments worked out?': (db, money) => {
    const list = positions(db).filter((p) => p.sharesNano > 0 && p.value !== null).map((p) => ({ ...p, gain: p.value! - p.invested })).sort((a, b) => b.gain - a.gain);
    const best = list[0]!, total = list.reduce((sum, p) => sum + p.gain, 0);
    return {
      lookups: [look('holdings')],
      text: `**${best.name}** did best so far. Worth now, compared with what you paid:\n\n${list.map((p) => `- ${p.name}: **${p.gain < 0 ? '' : '+'}${money(p.gain)}**, now ${money(p.value!)}`).join('\n')}\n\nAll together that is ${money(total)} ${total < 0 ? 'less' : 'more'} than you paid, without dividends. It says what happened, not what comes next.`,
    };
  },
};
export const QUESTIONS = Object.keys(ANSWERS);

export function keely(db: Db, question: string, locale?: string): Answer {
  const money = (minor: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(minor / 100);
  const answer = ANSWERS[question.trim()];
  if (!answer) return { lookups: [], changes: [], sources: [], text: `In this demo I can only answer these, because there is no AI model behind it:\n\n${QUESTIONS.map((q) => `- ${q}`).join('\n')}\n\nIn your own Keel, you connect the AI model you like and ask me anything.` };
  const a = answer(db, money);
  return { lookups: [], changes: [], sources: [], ...a, text: `${a.text}\n\n${PREPARED}` };
}

/** The analysis on Insights: the app's own code, with these sentences in place of a model's. The figures follow the demo's data. */
export function analyse(db: Db, locale?: string) {
  const money = (minor: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(minor / 100);
  return writeInsights(db, undefined, async () => {
    const f = insightsFacts(db)!, check = (id: string) => f.checks.find((c) => c.id === id);
    const ok = (id: string) => check(id)?.status === 'ok', want = check('wants')?.parts?.[0];
    const rated = (id: string, title: string, good: string, not: string) => ({ kind: ok(id) ? 'good' as const : 'watch' as const, title, text: ok(id) ? good : not });
    const less = want ? Math.round(want.amount * 0.8 / 500) * 500 : 0;
    const open = listGoals(db).map((g) => ({ name: g.name, missing: g.target - g.reserved })).filter((g) => g.missing > 0);
    const top: InsightsText['top'] = [];
    if (open[0]) top.push({ area: 'goals', text: `Put ${money(Math.ceil(open[0].missing / 600) * 100)} a month aside, and your goal “${open[0].name}” is full in six months.` });
    if (want && less > 0) top.push({ area: 'spending', text: `Set ${money(less)} a month for ${want.name}. You usually spend ${money(want.amount)}, so this keeps ${money(want.amount - less)} more.` });
    if (f.netWorth.debts > 0) top.push({ area: 'debts', text: `You owe ${money(f.netWorth.debts)} and keep ${money(f.netWorth.cash)} in cash. Check whether paying off early saves you interest.` });
    return JSON.stringify({
      top,
      split: {
        headline: f.split.saved > 0 ? 'You live well within your income' : 'You spend more than you earn',
        points: [
          rated('housing', ok('housing') ? 'Housing fits' : 'Housing is heavy', 'Your home leaves enough room for everything else.', 'It is the one cost you can’t change quickly, so keep the others flexible.'),
          ...(want ? [{ kind: 'info' as const, title: want.name, text: 'It is your biggest want. A fixed amount a month is the easiest way to keep it in check.' }] : []),
        ],
        suggestion: want && less > 0 ? `Plan ${money(less)} a month for ${want.name}.` : '',
      },
      safety: {
        headline: ok('buffer') ? 'A bad month would not hurt you' : 'Your buffer needs attention',
        points: [
          rated('buffer', 'Emergency fund', 'You could pay your bills for months without a salary.', 'It should carry your bills for three to six months.'),
          rated('invested', 'Steady investing', 'You invest a fixed part of your income and still have money left over.', 'A small fixed amount each month is easier to keep up than a large one now and then.'),
        ],
        suggestion: open[0] ? `Fill “${open[0].name}” before you start a new goal.` : '',
      },
      portfolio: {
        headline: ok('core') ? 'A broad and calm mix' : 'Your mix depends on a few bets',
        points: [
          rated('core', 'Broad core', 'Index funds and bonds carry it, so no single company decides the result.', 'More of it in broad funds would make the result depend less on single companies.'),
          ...(f.fundCosts.known < f.fundCosts.funds.length ? [{ kind: 'info' as const, title: 'Unknown costs', text: 'You haven’t entered what your funds cost. It comes off your return every year.' }] : []),
        ],
        suggestion: f.fundCosts.known < f.fundCosts.funds.length ? 'Look up the yearly cost of each fund and enter it below.' : '',
      },
    } satisfies InsightsText);
  }, locale);
}

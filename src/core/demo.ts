// Sample data for `npm run demo`: one invented person, thirteen months of bookings up to today, and something on every page.
// It goes through the same imports, rules and links as real data. Every name, amount and ISIN is made up.
import type { Db } from './db.ts';
import { suggestFromAssistant, uncategorisedGroups } from '../ai/categorise.ts';
import { saveBudget, type Budget } from './budget.ts';
import { saveExpected } from './expected.ts';
import { saveGoal } from './goals.ts';
import { importTrades, type TradeRow } from './holdings.ts';
import { setHiddenClasses } from './holds.ts';
import { createAccount, createRule, importRows, listCategories, type ImportRow } from './ledger.ts';
import { addManual, updateManual } from './manual.ts';
import { recordNetWorth } from './networth.ts';
import { addPhysical, fineMg, setMetalPrice, valueOf } from './physical.ts';
import { saveBirthYear } from './plan.ts';
import { decideReconciliation, reviewReconciliation } from './reconciliation.ts';

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Why the demo refuses a request, or null. There is nothing real to sync or connect, and restoring writes to the real backup folder. */
export function demoRefusal(method: string, path: string): string | null {
  return method !== 'GET' && /^\/api\/(sync|connections|enablebanking|parqet|linked|metal-prices|backups\/(restore|auto)|settings\/ai\/(chatgpt|openrouter))(\/|$)/.test(path)
    ? 'Not in the demo: its data is made up, so there is nothing to sync, connect, restore or back up on a schedule.' : null;
}

/** Fills an empty database. The same day always gives the same data. */
export function seedDemo(db: Db, today = iso(Date.now())): void {
  if (db.prepare('SELECT 1 FROM accounts LIMIT 1').get()) throw new Error('Sample data only goes into an empty database.');
  db.transaction(() => fill(db, today))();
}

function fill(db: Db, today: string): void {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const now = Date.parse(today);
  const stamp = `${today} ${new Date().toISOString().slice(11, 19)}`; // "synced just now"
  const months = Array.from({ length: 13 }, (_, i) => iso(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 13 + i, 1)).slice(0, 7));

  const main = createAccount(db, { name: 'Everyday account', currency: 'EUR', kind: 'bank' });
  const savings = createAccount(db, { name: 'Savings account', currency: 'EUR', kind: 'bank' });
  const broker = createAccount(db, { name: 'Broker', currency: 'EUR', kind: 'broker' });
  const category = new Map(listCategories(db).map((c) => [c.name, c.id]));

  const merchants: Record<string, string[]> = {
    Salary: ['Nordlicht Studio'], Housing: ['Hausverwaltung Lindner', 'Stadtwerke Linden'], Insurance: ['Linden Insurance'],
    Groceries: ['Markthalle', 'Grüner Laden'], 'Dining out': ['Café Morgen', 'Trattoria Sole', 'Noodle Bar'], Transport: ['City Transit', 'Regio Rail'],
    Subscriptions: ['Tonspur Music', 'Kino Stream', 'Glasfaser Net'], Leisure: ['Boulder Hall'], Health: ['Apotheke am Park'],
    Shopping: ['Haus & Hof', 'Kleiderei'], Travel: ['Alpine Rail', 'Hotel Fjordblick'],
    'Internal transfer': ['Everyday account', 'Savings account', 'Broker'],
  };
  for (const [name, list] of Object.entries(merchants)) for (const pattern of list) createRule(db, { field: 'counterparty', pattern, categoryId: category.get(name)! });

  const rows = new Map<number, ImportRow[]>([[main, []], [savings, []], [broker, []]]);
  const book = (account: number, date: string, eur: number, counterparty: string, description = '') => {
    if (date <= today) rows.get(account)!.push({ line: rows.get(account)!.length + 1, date, amount: Math.round(eur * 100), currency: 'EUR', counterparty, description } as ImportRow);
  };
  const about = (from: number, to: number) => Math.round((from + rnd() * (to - from)) * 100) / 100;

  // Prices drift up with a wobble, so buys, today's values and the net worth history all agree.
  const funds = [
    { isin: 'XX00DEMO0011', name: 'World Stock Index ETF', price: 96, monthly: 420, opening: 85 },
    { isin: 'XX00DEMO0029', name: 'Emerging Markets Index ETF', price: 34, monthly: 120, opening: 60 },
    { isin: 'XX00DEMO0037', name: 'Euro Government Bond ETF', price: 48, monthly: 60, opening: 30 },
    { isin: 'XX00DEMO0045', name: 'Nordwind Turbines', price: 61, monthly: 0, opening: 22 },
  ];
  const priceAt = (price: number, day: string) => { const k = (now - Date.parse(day)) / DAY; return price * (1 - k * 0.0003 + 0.018 * Math.sin(k / 19) + 0.007 * Math.sin(k / 4.3)); };
  const trades: TradeRow[] = [];
  const trade = (day: string, type: 'buy' | 'sell' | 'dividend', f: (typeof funds)[number], shares: number, eur: number) => {
    if (day <= today) trades.push({ occurredAt: `${day}T09:00:00Z`, type, isin: f.isin, name: f.name, sharesNano: Math.round(shares * 1e9), amount: Math.round((type === 'buy' ? -eur : eur) * 100), fees: type === 'dividend' ? 0 : 100, taxes: 0, currency: 'EUR' });
  };
  const start = `${months[0]}-01`;
  for (const f of funds) trade(iso(Date.parse(start) - 40 * DAY), 'buy', f, f.opening, f.opening * priceAt(f.price, start) * 0.94);

  months.forEach((m, i) => {
    const on = (d: number) => `${m}-${String(d).padStart(2, '0')}`, calendar = Number(m.slice(5));
    book(main, on(1), i < 6 ? 3520 : 3650, 'Nordlicht Studio', 'Salary');
    book(main, on(1), -1180, 'Hausverwaltung Lindner', 'Rent');
    book(main, on(3), -82, 'Stadtwerke Linden', 'Electricity and heating');
    book(main, on(4), -64.5, 'Linden Insurance', 'Household and liability');
    book(main, on(5), -58, 'City Transit', 'Monthly pass');
    book(main, on(6), i > 10 ? -12.99 : -10.99, 'Tonspur Music');
    book(main, on(8), -14.99, 'Kino Stream');
    book(main, on(9), -39.9, 'Glasfaser Net', 'Internet');
    book(main, on(10), -34.9, 'Boulder Hall', 'Membership');
    for (let k = 0; k < 8; k++) book(main, on(2 + k * 3), -about(24, 68), k % 2 ? 'Markthalle' : 'Grüner Laden');
    for (let k = 0; k < 6; k++) book(main, on(3 + k * 4), -about(9, 42), merchants['Dining out']![k % 3]!);
    book(main, on(12), -about(8, 34), 'Apotheke am Park');
    book(main, on(16), -about(35, 190), i % 2 ? 'Kleiderei' : 'Haus & Hof');
    if (i % 3 === 1) book(main, on(18), -about(28, 64), 'Regio Rail');
    if (calendar === 7) { book(main, on(11), -214, 'Alpine Rail'); book(main, on(14), -486, 'Hotel Fjordblick', '4 nights'); }
    // Merchants without a rule yet: these wait on the Review page.
    if (i % 2 === 0) book(main, on(7), -about(12, 30), 'Buchhandlung Eule');
    if (i % 4 === 0) book(main, on(13), -about(40, 95), 'Fahrrad Kontor', 'Service');
    if (i % 5 === 2) book(main, on(15), -about(25, 60), 'Blumen Iris');

    book(main, on(2), -600, 'Broker', 'Savings plan'); book(broker, on(2), 600, 'Everyday account', 'Savings plan');
    book(main, on(2), -300, 'Savings account', 'Monthly saving'); book(savings, on(2), 300, 'Everyday account', 'Monthly saving');
    for (const f of funds) if (f.monthly) trade(on(3), 'buy', f, f.monthly / priceAt(f.price, on(3)), f.monthly);
    if (calendar % 3 === 0) trade(on(20), 'dividend', funds[0]!, 0, 21.4 + i);
    if (i === 8) trade(on(14), 'sell', funds[3]!, 8, 8 * priceAt(funds[3]!.price, on(14)));
  });
  for (const [account, list] of rows) importRows(db, account, list);
  importTrades(db, broker, trades);

  // Every transfer is linked except the newest month's, so Review has something to confirm.
  const newest = rows.get(broker)!.at(-1)?.date ?? '';
  for (const c of reviewReconciliation(db).candidates) if (c.kind === 'transfer' && c.date < newest) decideReconciliation(db, 'transfer', c.transactionId, c.targetId, true);
  const open = new Map(uncategorisedGroups(db).map((g) => [g.label, g.key]));
  const picks = [['Buchhandlung Eule', 'Shopping', 'high', 'Book shop'], ['Fahrrad Kontor', 'Transport', 'high', 'Bicycle repair'], ['Blumen Iris', 'Gifts', 'medium', 'Florist, probably presents']] as const;
  suggestFromAssistant(db, picks.flatMap(([label, name, confidence, reason]) => (open.has(label) ? [{ merchant: open.get(label)!, categoryId: category.get(name)!, confidence, reason }] : [])));

  // What each account held at the end of a day: an opening amount plus its bookings.
  const opening = new Map([[main, 210_000], [savings, 640_000], [broker, 4_210 - rows.get(broker)!.reduce((n, r) => n + r.amount, 0)]]);
  const balance = (account: number, day: string) => account === broker ? 4_210 : rows.get(account)!.reduce((n, r) => (r.date <= day ? n + r.amount : n), opening.get(account)!);
  const connection = db.prepare(`INSERT INTO connections (bank, country, status, valid_until, last_synced_at) VALUES ('Demo Bank', 'DE', 'active', ?, ?)`)
    .run(`${iso(now + 120 * DAY)}T00:00:00Z`, stamp).lastInsertRowid;
  for (const account of [main, savings, broker]) db.prepare(`UPDATE accounts SET connection_id = ?, balance_minor = ?, balance_currency = 'EUR', balance_at = ?, balance_type = 'CLBD', balance_fetched_at = ? WHERE id = ?`)
    .run(account === broker ? null : connection, balance(account, today), today, stamp, account);

  const valueAt = (day: string) => funds.map((f) => {
    const shares = trades.reduce((n, t) => (t.isin === f.isin && t.occurredAt.slice(0, 10) <= day ? n + (t.type === 'buy' ? t.sharesNano : t.type === 'sell' ? -t.sharesNano : 0) : n), 0) / 1e9;
    return Math.round(shares * priceAt(f.price, day) * 100);
  });
  const values = valueAt(today), yesterday = funds.map((f, i) => Math.round(values[i]! * priceAt(f.price, iso(now - DAY)) / priceAt(f.price, today)));
  funds.forEach((f, i) => db.prepare(`INSERT INTO market_values (asset, currency, value_minor, price, quoted_at, source, updated_at, day_start_minor, day_gain_minor) VALUES (?, 'EUR', ?, ?, ?, 'demo', ?, ?, ?)`)
    .run(f.isin, values[i], priceAt(f.price, today).toFixed(2), stamp, stamp, yesterday[i], values[i]! - yesterday[i]!));
  db.prepare(`INSERT INTO settings (key, value) VALUES ('parqet_last_sync', ?)`).run(`${stamp.replace(' ', 'T')}Z`);

  setHiddenClasses(db, []);
  const coin = { name: 'Gold coin, 1/4 oz', metal: 'gold' as const, pieces: 2, weightMg: 7776, purity: 9999, boughtOn: iso(now - 420 * DAY), cost: 138_000, currency: 'EUR' };
  const goldPerKg = 11_000_000;
  addPhysical(db, coin);
  setMetalPrice(db, 'gold', 'EUR', goldPerKg, stamp, 'demo');

  // Valued twice a year; the net worth history uses the value known on each day.
  const pension = [[400, 1_420_000], [210, 1_535_000], [30, 1_668_000]] as const, loan = [[400, 620_000], [210, 540_000], [30, 460_000]] as const;
  for (const [name, kind, steps] of [['Company pension', 'pension', pension], ['Student loan', 'loan', loan]] as const) {
    const item = addManual(db, { name, kind, value: steps[0][1], currency: 'EUR', asOf: iso(now - steps[0][0] * DAY) });
    for (const [ago, value] of steps.slice(1)) updateManual(db, item, value, iso(now - ago * DAY));
  }

  for (const g of [{ name: 'Emergency fund', target: 900_000, was: 560_000, reserved: 720_000 }, { name: 'Trip to Norway', target: 280_000, was: 60_000, reserved: 150_000 }]) {
    const input = { accountId: savings, name: g.name, target: g.target, note: '' };
    const id = saveGoal(db, { ...input, reserved: g.was, confirmedOn: iso(now - 150 * DAY) });
    saveGoal(db, { ...input, reserved: g.reserved, confirmedOn: today }, id);
  }

  saveExpected(db, { name: 'Linden Motor Insurance', amount: 41_800, currency: 'EUR', dueOn: iso(now + 40 * DAY), every: 12 });

  const line = (group: string, name: string, eur: number, match: { category?: string; pattern?: string; transfer?: boolean }) => ({ id: name.toLowerCase().replaceAll(' ', '-'), group, name, amount: eur * 100, categoryId: match.category ? category.get(match.category)! : null, pattern: match.pattern ?? '', accountId: match.transfer ? main : null, transfer: !!match.transfer, note: '' });
  const plan: Budget = { currency: 'EUR', income: 365_000, items: [
    line('Home', 'Rent', 1180, { category: 'Housing', pattern: 'Lindner' }), line('Home', 'Electricity', 85, { category: 'Housing', pattern: 'Stadtwerke' }),
    line('Home', 'Insurance', 65, { category: 'Insurance' }), line('Home', 'Groceries', 380, { category: 'Groceries' }), line('Home', 'Transport', 90, { category: 'Transport' }),
    line('Everyday', 'Dining out', 160, { category: 'Dining out' }), line('Everyday', 'Shopping', 150, { category: 'Shopping' }), line('Everyday', 'Leisure', 60, { category: 'Leisure' }),
    line('Everyday', 'Health', 30, { category: 'Health' }), line('Subscriptions', 'Subscriptions', 70, { category: 'Subscriptions' }),
    line('Savings & Investing', 'Savings', 300, { pattern: 'Savings account', transfer: true }), line('Savings & Investing', 'Investing', 600, { pattern: 'Broker', transfer: true }),
  ] };
  for (const m of months.slice(-6)) saveBudget(db, m, plan);
  saveBirthYear(db, Number(today.slice(0, 4)) - 34);

  const past = db.prepare(`INSERT INTO net_worth_history (day, currency, total_minor, cash_minor, investments_minor, metals_minor, other_minor, debts_minor, approx) VALUES (?, 'EUR', ?, ?, ?, ?, ?, ?, 0)`);
  const metals = valueOf(fineMg(coin.pieces, coin.weightMg, coin.purity), goldPerKg);
  for (let k = Math.round((now - Date.parse(start)) / DAY); k > 0; k--) {
    const day = iso(now - k * DAY), known = (steps: readonly (readonly [number, number])[]) => steps.findLast(([ago]) => ago >= k)![1];
    const cash = balance(main, day) + balance(savings, day) + balance(broker, day), invested = valueAt(day).reduce((a, b) => a + b, 0);
    past.run(day, cash + invested + metals + known(pension) - known(loan), cash, invested, metals, known(pension), known(loan));
  }
  recordNetWorth(db);
}

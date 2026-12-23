import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { createAccount, importRows } from './ledger.ts';
import { project } from './projection.ts';
import { birthYearSchema, planFacts, saveBirthYear, saveScenario } from './plan.ts';
import { goalPace, saveGoal } from './goals.ts';
import { recordNetWorth } from './networth.ts';

test('projection compounds the growing pot monthly, adds savings, and takes a one-off from cash', () => {
  const flat = project({ growing: 0, flat: 0 }, { saved: 1_000, invested: 600, rate: 0, years: 2, oneOff: null });
  assert.deepEqual(flat.map((p) => p.total), [0, 12_000, 24_000]);
  assert.equal(flat[2]!.growing, 14_400);
  const grown = project({ growing: 100_000, flat: 50_000 }, { saved: 0, invested: 0, rate: 0.12, years: 1, oneOff: { amount: -20_000, year: 1 } });
  assert.equal(grown[1]!.growing, 112_000); // 12 % a year, compounded monthly, is 12 % after a year
  assert.equal(grown[1]!.total, 142_000);
});

test('plan facts: cash forecast from regular payments and everyday spending, the pace, and last month', () => {
  const db = openDb({ path: ':memory:' });
  try {
    const id = createAccount(db, { name: 'Bank', currency: 'EUR', kind: 'bank' });
    const rows: { date: string; amount: number; currency: string; counterparty: string; description: string }[] = [];
    const add = (date: string, amount: number, counterparty: string) => rows.push({ date, amount, currency: 'EUR', counterparty, description: '' });
    for (let m = 1; m <= 11; m++) {
      const mm = String(m).padStart(2, '0');
      add(`2026-${mm}-01`, -900_00, 'Landlord');
      add(`2026-${mm}-27`, 3_000_00, 'Employer GmbH');
      add(`2026-${mm}-0${(m % 7) + 1}`, -(300_00 + m * 50_00), 'Supermarket'); // swings: everyday spending, not regular
    }
    importRows(db, id, rows);
    db.prepare(`UPDATE accounts SET balance_minor = 2_000_00, balance_currency = 'EUR' WHERE id = ?`).run(id);
    recordNetWorth(db, '2026-10-31');
    db.prepare(`UPDATE accounts SET balance_minor = 2_500_00 WHERE id = ?`).run(id);
    recordNetWorth(db, '2026-11-30');

    const p = planFacts(db, '2026-12-09');
    assert.equal(p.currency, 'EUR');
    assert.equal(p.months, 6);
    // June–November: spending 900 + 600…850, left over 3000 minus that; the median of six.
    assert.equal(p.pace.saved, 3_000_00 - 900_00 - 725_00);
    const f = p.forecast!;
    assert.equal(f.start, 2_500_00);
    assert.equal(f.everyday, 725_00); // typical spending minus the rent
    assert.deepEqual(f.events.slice(0, 2), [
      { day: '2026-12-09', name: 'Landlord', amount: -900_00 }, // due on the 2nd, not booked yet: expected today
      { day: '2026-12-28', name: 'Employer GmbH', amount: 3_000_00 },
    ]);
    assert.equal(f.days[0]!.balance, 1_600_00);
    assert.equal(f.low.day, '2026-12-27'); // the day before payday
    assert.equal(f.days.length, 91);

    const r = p.review!;
    assert.equal(r.month, '2026-11');
    assert.equal(r.spending, 900_00 + 850_00);
    assert.equal(r.typical!.spending, 900_00 + 675_00); // May–October
    assert.deepEqual(r.worth, { from: '2026-10-31', to: '2026-11-30', change: 500_00 });

    saveScenario(db, { currency: 'EUR', saved: 1_000_00, invested: 500_00, rate: 0.04, years: 20, oneOff: null });
    assert.equal(planFacts(db, '2026-12-09').scenario!.years, 20);
    saveScenario(db, null);
    assert.equal(planFacts(db, '2026-12-09').scenario, null);

    assert.equal(planFacts(db, '2026-12-09').birthYear, null);
    assert.ok(planFacts(db, '2026-12-09').peers.every((g) => !g.yours));
    saveBirthYear(db, 1994);
    assert.equal(planFacts(db, '2026-12-09').birthYear, 1994);
    assert.throws(() => birthYearSchema.parse({ year: 2030 }));
    const group = (year: number) => { saveBirthYear(db, year); return planFacts(db, '2026-12-09').peers.filter((g) => g.yours).map((g) => [g.ages, g.median]); };
    assert.deepEqual(group(1992), [['25–34', 19_100_00]]); // 34
    assert.deepEqual(group(1991), [['35–44', 75_100_00]]); // 35
    assert.deepEqual(group(1930), [['75+', 149_400_00]]);
    assert.deepEqual(group(2011), []); // 15: younger than the survey
  } finally { db.close(); }
});

test('goal pace: the growth between the first and latest confirmation, and when the target is reached at that pace', () => {
  const db = openDb({ path: ':memory:' });
  try {
    const accountId = createAccount(db, { name: 'Bank', currency: 'EUR', kind: 'bank' });
    db.prepare(`UPDATE accounts SET balance_minor = 1_000_000, balance_currency = 'EUR' WHERE id = ?`).run(accountId);
    const goal = { accountId, name: 'Emergency', target: 10_000_00, reserved: 0, confirmedOn: '2026-09-01', note: '' };
    const gid = saveGoal(db, goal);
    assert.deepEqual(goalPace(db, '2026-12-09'), {}); // one confirmation: no pace yet
    saveGoal(db, { ...goal, reserved: 3_000_00, confirmedOn: '2026-12-01' }, gid);
    const pace = goalPace(db, '2026-12-09')[gid]!;
    assert.ok(Math.abs(pace.perMonth - 1_000_00) < 10_00, String(pace.perMonth)); // 3 000 over 91 days
    assert.equal(pace.reachBy, '2027-07'); // 7 000 to go at ≈ 1 000 a month
  } finally { db.close(); }
});

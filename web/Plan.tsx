// The planner: where your cash is heading over the next weeks, where net worth could be in some years (your pace against
// a what-if you set), and how last month went. Keel computes everything; nothing here moves money.
import { useEffect, useState, type FormEvent } from 'react';
import type { Goal, goalPace } from '../src/core/goals.ts';
import type { PlanFacts, Scenario } from '../src/core/plan.ts';
import { project, type Assumptions } from '../src/core/projection.ts';
import { formatMoney, parseAmount, toDecimal } from '../src/core/money.ts';
import { api, useDataVersion } from './api.ts';
import { LOCALE } from './dates.ts';
import { Info } from './feedback.tsx';
import { BarLineChart } from './charts.tsx';
import { Avatar } from './ui.tsx';

type Run = (p: Promise<unknown>) => void;
const date = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' });
const monthName = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' });
const amountOf = (text: string, currency: string) => { const s = text.trim(); return parseAmount(s, s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.', currency); };

export function Plan({ run }: { run: Run }) {
  const [p, setP] = useState<PlanFacts | null>(null);
  const [a, setA] = useState<Assumptions | null>(null);
  const [form, setForm] = useState(0); // remounts the what-if form after a reset
  const [error, setError] = useState('');
  const version = useDataVersion();
  const show = (f: PlanFacts) => { setP(f); setA(f.scenario ?? f.pace); setForm((n) => n + 1); };
  useEffect(() => run(api<PlanFacts>('/api/plan').then(show)), [version]);
  if (!p || !a) return null;

  const cur = p.currency, fmt = (v: number) => formatMoney(v, cur);
  const tick = (v: number) => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(Number(toDecimal(Math.round(v), cur)));
  const pace = project(p.start, { ...p.pace, years: a.years }), mine = project(p.start, a);
  const end = mine.at(-1)!, paceEnd = pace.at(-1)!;
  const key = (x: Assumptions) => [x.saved, x.invested, x.rate, x.years, x.oneOff?.amount, x.oneOff?.year].join();
  const changed = key(a) !== key(p.scenario ?? p.pace);

  const read = (e: FormEvent<HTMLFormElement>) => {
    const f = new FormData(e.currentTarget), s = (k: string) => String(f.get(k) ?? '').trim();
    try {
      const oneOff = s('oneOff') && amountOf(s('oneOff'), cur) !== 0 ? { amount: amountOf(s('oneOff'), cur), year: Number(s('oneOffYear')) } : null;
      const next = { saved: amountOf(s('saved'), cur), invested: amountOf(s('invested'), cur), rate: Number(s('rate').replace(',', '.')) / 100, years: Number(s('years')), oneOff };
      if (!Number.isFinite(next.rate) || !Number.isInteger(next.years) || next.years < 1 || next.years > 60 || (oneOff && !(oneOff.year >= 0 && oneOff.year <= next.years))) throw new Error('Years run from 1 to 60, and the one-off falls within them.');
      setA(next); setError('');
    } catch (err) { setError((err as Error).message); }
  };
  const save = () => run(api<PlanFacts>('/api/plan/scenario', { method: 'PUT', body: { ...a, currency: cur } satisfies Scenario }).then(show));
  const reset = () => run(api<PlanFacts>('/api/plan/scenario', { method: 'DELETE' }).then(show));

  const f = p.forecast, r = p.review;
  const vs = (v: number, typical: number | undefined, good: 'up' | 'down') => {
    if (typical === undefined || typical === 0) return null;
    const d = (v - typical) / Math.abs(typical);
    if (Math.abs(d) < 0.03) return <small className="muted">about as usual</small>;
    return <small className={(d > 0) === (good === 'up') ? 'pos' : 'neg'}>{d > 0 ? '+' : '−'}{Math.abs(Math.round(d * 100))} % vs usual</small>;
  };

  return (
    <>
      <div className="hero hero-split">
        <div>
          <span className="hero-label">In {a.years} {a.years === 1 ? 'year' : 'years'}{p.scenario || changed ? ', with your what-if' : ', at your current pace'}</span>
          <b className="hero-value">{fmt(end.total)}</b>
          <div className="chips">
            {(p.scenario || changed) && <span className={`chip ${end.total >= paceEnd.total ? 'up' : 'down'}`}>{end.total >= paceEnd.total ? '+' : '−'}{fmt(Math.abs(end.total - paceEnd.total))} vs your pace</span>}
            <span className="chip" title="Amounts are in today's prices only if returns beat inflation by the rate you set">before inflation and tax</span>
          </div>
        </div>
        <div className="hero-stats">
          <div><span>Net worth today</span><b>{fmt(p.start.growing + p.start.flat)}</b><small>{fmt(p.start.growing)} invested</small></div>
          <div><span>Left over a month</span><b>{fmt(p.pace.saved)}</b><small>{p.months ? `typical of ${p.months} months` : 'no complete month yet'}</small></div>
          <div><span>Invested a month</span><b>{fmt(p.pace.invested)}</b><small>typical</small></div>
        </div>
      </div>

      <div className="grid halves">
        <div className="stack">
        <GoalPace p={p} run={run} />
        <section>
          <div className="card-head"><div>
            <h2>Next 90 days {f && <Info>Regular and expected payments on their dates, plus {fmt(f.everyday)} a month of everyday spending.</Info>}</h2>
            <p>{f ? `Your bank cash, from today's ${fmt(f.start)}.` : 'Connect a bank (or sync it) to see where your cash is heading.'}</p>
          </div></div>
          {f && <>
            <p className={f.low.balance < 0 ? 'neg' : 'muted small'}>Lowest {fmt(f.low.balance)} on {date(f.low.day)}{f.low.balance < 0 ? ': plan a transfer before then.' : '.'}</p>
            <BarLineChart rows={f.days.map((d) => ({ label: new Date(`${d.day}T12:00:00`).toLocaleDateString(LOCALE, { day: 'numeric', month: 'numeric' }), title: date(d.day), values: { balance: d.balance } }))} bars={[]}
              line={{ key: 'balance', label: 'Bank cash', color: 'var(--text)' }} format={fmt} tick={tick} height={200} />
            {f.events.length > 0 && <ul className="list">
              {f.events.slice(0, 6).map((e, i) => (
                <li key={i} className="item"><Avatar name={e.name} /><div className="item-main"><div className="item-title">{e.name}</div><div className="item-sub">{date(e.day)}</div></div>
                  <div className="item-end"><b className={e.amount < 0 ? '' : 'pos'}>{fmt(e.amount)}</b></div></li>
              ))}
            </ul>}
          </>}
        </section>
        </div>

        <div className="stack">
        <Peers p={p} run={run} onSaved={show} />
        <section>
          <div className="card-head"><div>
            <h2>What if <Info>Securities, metals and pensions grow at the return you set; cash does not.</Info></h2>
            <p>Save or invest more, or plan a big purchase.</p>
          </div></div>
          <form key={form} className="row" onInput={read} onSubmit={(e) => { e.preventDefault(); save(); }}>
            <label>Left over a month <input name="saved" inputMode="decimal" size={9} defaultValue={toDecimal(a.saved, cur)} /></label>
            <label>of which invested <input name="invested" inputMode="decimal" size={9} defaultValue={toDecimal(a.invested, cur)} /></label>
            <label>Return a year <input name="rate" inputMode="decimal" size={4} defaultValue={String(Math.round(a.rate * 1000) / 10)} /> %</label>
            <label>Years <input name="years" type="number" min={1} max={60} defaultValue={a.years} style={{ width: '4.5em' }} /></label>
            <label>One-off <input name="oneOff" inputMode="decimal" size={9} placeholder="-20000" defaultValue={a.oneOff ? toDecimal(a.oneOff.amount, cur) : ''} /></label>
            <label>in year <input name="oneOffYear" type="number" min={0} max={60} defaultValue={a.oneOff?.year ?? 1} style={{ width: '4.5em' }} /></label>
            <button className="primary" disabled={!changed || !!error}>Save what-if</button>
            {p.scenario && <button type="button" onClick={reset}>Back to my pace</button>}
          </form>
          {error && <p className="error" role="alert">{error}</p>}
          <BarLineChart rows={mine.map((m, i) => ({ label: `${new Date().getFullYear() + m.year}`, title: `Year ${m.year}`, values: { pace: pace[i]!.total, mine: m.total } }))} bars={[]}
            line={[{ key: 'pace', label: 'Current pace', color: 'var(--text-3)' }, { key: 'mine', label: 'What-if', color: 'var(--accent)' }]} format={fmt} tick={tick} height={220} />
        </section>
        </div>
      </div>

      {r && (
        <section>
          <div className="card-head"><div>
            <h2>{monthName(r.month)} in review</h2>
            <p>Your last complete month against the months before it.</p>
          </div></div>
          <div className="stats">
            <div className="stat"><span>Income</span><b>{fmt(r.income)}</b>{vs(r.income, r.typical?.income, 'up')}</div>
            <div className="stat"><span>Spending</span><b>{fmt(r.spending)}</b>{vs(r.spending, r.typical?.spending, 'down')}</div>
            <div className="stat"><span>Left over</span><b className={r.leftOver < 0 ? 'neg' : ''}>{fmt(r.leftOver)}</b>{vs(r.leftOver, r.typical?.leftOver, 'up')}</div>
            <div className="stat"><span>Invested</span><b>{fmt(r.invested)}</b></div>
            <div className="stat"><span>Net worth</span><b className={r.worth && r.worth.change < 0 ? 'neg' : ''}>{r.worth ? `${r.worth.change >= 0 ? '+' : ''}${fmt(r.worth.change)}` : '–'}</b>
              <small className="muted">{r.worth ? `${date(r.worth.from)} – ${date(r.worth.to)}` : 'recorded from now on'}</small></div>
          </div>
          {r.priceChanges.length > 0 && <p className="muted small">Price changes: {r.priceChanges.map((c) => `${c.name} ${formatMoney(c.previous, c.currency)} → ${formatMoney(c.amount, c.currency)}`).join(' · ')}</p>}
        </section>
      )}
    </>
  );
}

/** Being on track is measured against the person's own goals. */
function GoalPace({ p, run }: { p: PlanFacts; run: Run }) {
  const [g, setG] = useState<{ goals: Goal[]; pace: ReturnType<typeof goalPace> } | null>(null);
  useEffect(() => run(api<NonNullable<typeof g>>('/api/goals').then(setG)), [p]);
  const when = (goal: Goal) => {
    if (goal.reserved >= goal.target) return 'Reached';
    const pace = g!.pace[goal.id];
    return !pace ? (goal.wholeAccount ? 'Needs a month of bookings to show your pace' : 'Confirm the balance again to see your pace') : pace.reachBy ? `There around ${monthName(pace.reachBy)}` : 'Not growing yet';
  };
  const goals = g?.goals.filter((x) => !x.archived) ?? [];
  return (
      <section>
        <div className="card-head"><div><h2>On track for your goals</h2><p>When you get there at your pace so far.</p></div></div>
        {goals.length > 0 ? <ul className="list">
          {goals.map((x) => (
            <li key={x.id} className="item"><Avatar name={x.name} /><div className="item-main"><div className="item-title">{x.name}</div><div className="item-sub">{when(x)}</div></div>
              <div className="item-end"><b>{formatMoney(x.reserved, x.currency)}</b><small className="muted">of {formatMoney(x.target, x.currency)}</small></div></li>
          ))}
        </ul> : g && <p className="muted">No goals yet. Add one under Goals to see when you reach it.</p>}
      </section>
  );
}

/** Real household medians by age as context, without a verdict. */
function Peers({ p, run, onSaved }: { p: PlanFacts; run: Run; onSaved: (f: PlanFacts) => void }) {
  const [editing, setEditing] = useState(false);
  const fmt = (v: number) => formatMoney(v, p.currency), worth = p.start.growing + p.start.flat;
  const max = Math.max(1, worth, ...p.peers.map((x) => x.median));
  const saveYear = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const year = Number(new FormData(e.currentTarget).get('year'));
    run(api<PlanFacts>('/api/plan/birth-year', { method: 'PUT', body: { year } }).then((f) => { onSaved(f); setEditing(false); }));
  };
  const bar = (label: string, value: number, kind: string) => (
    <li key={label} className={kind}><span>{label}</span><span className="peer-bar" aria-hidden="true"><span style={{ width: `${(Math.max(0, value) / max) * 100}%` }} /></span><b className="num">{fmt(value)}</b></li>
  );
  return (
      <section>
        <div className="card-head"><div><h2>Net worth by age in Germany <Info>Medians for whole households, by the age of the highest earner, so a couple counts as one. Years spent studying are not accounted for, and state pension claims are left out.</Info></h2><p>What the household in the middle of each age group owns, minus debts.</p></div>
          {p.birthYear && !editing && <button className="link" onClick={() => setEditing(true)}>Born {p.birthYear}</button>}</div>
        {(!p.birthYear || editing) && <form className="row" onSubmit={saveYear}>
          <label>Your birth year <input name="year" type="number" inputMode="numeric" min={1900} max={new Date().getFullYear() - 14} defaultValue={p.birthYear ?? ''} required style={{ width: 110 }} /></label>
          <button className="primary">Mark my age group</button>
          {editing && <button type="button" className="link" onClick={() => setEditing(false)}>Cancel</button>}
        </form>}
        {p.peers.length > 0
          ? <ul className="peers">{bar('You', worth, 'you')}{p.peers.map((x) => bar(x.ages, x.median, x.yours ? 'yours' : ''))}</ul>
          : <p className="muted">Needs an exchange rate from euros to {p.currency}.</p>}
        <p className="muted small">Source: <a href="https://publikationen.bundesbank.de/content/954660" target="_blank" rel="noreferrer">Bundesbank household wealth survey 2023</a>.</p>
      </section>
  );
}

// The planner: where your cash is heading over the next weeks, where net worth could be in some years (your pace against
// a what-if you set), and how last month went. Keel computes everything; nothing here moves money.
import { useEffect, useState, type FormEvent } from 'react';
import type { PlanFacts, Scenario } from '../src/core/plan.ts';
import { BENCHMARK_AGES, SAVINGS_RATE_GUIDE, benchmarkMultiple, project, type Assumptions, type Start } from '../src/core/projection.ts';
import { formatMoney, parseAmount, toDecimal } from '../src/core/money.ts';
import { api, useDataVersion } from './api.ts';
import { BarLineChart } from './charts.tsx';
import { Avatar, Ring } from './ui.tsx';

type Run = (p: Promise<unknown>) => void;
const date = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const monthName = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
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

      <Benchmark p={p} run={run} onSaved={show} />

      <div className="grid halves">
        <section>
          <div className="card-head"><div>
            <h2>Next 90 days</h2>
            <p>{f ? `From today's ${fmt(f.start)}: regular payments on their dates, plus ${fmt(f.everyday)} a month of everyday spending.` : 'Connect a bank (or sync it) to see where your cash is heading.'}</p>
          </div></div>
          {f && <>
            <p className={f.low.balance < 0 ? 'neg' : 'muted small'}>Lowest {fmt(f.low.balance)} on {date(f.low.day)}{f.low.balance < 0 ? ': plan a transfer before then.' : '.'}</p>
            <BarLineChart rows={f.days.map((d) => ({ label: new Date(`${d.day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'numeric' }), title: date(d.day), values: { balance: d.balance } }))} bars={[]}
              line={{ key: 'balance', label: 'Bank cash', color: 'var(--text)' }} format={fmt} tick={tick} height={200} />
            {f.events.length > 0 && <ul className="list">
              {f.events.slice(0, 6).map((e, i) => (
                <li key={i} className="item"><Avatar name={e.name} /><div className="item-main"><div className="item-title">{e.name}</div><div className="item-sub">{date(e.day)}</div></div>
                  <div className="item-end"><b className={e.amount < 0 ? '' : 'pos'}>{fmt(e.amount)}</b></div></li>
              ))}
            </ul>}
          </>}
        </section>

        <section>
          <div className="card-head"><div>
            <h2>What if</h2>
            <p>Change your pace: save or invest more, or plan a big purchase. Securities, metals and pensions grow; cash does not.</p>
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

/** How net worth and the saving rate compare with the usual guideline for your age and income, now and at the next ages at your pace. */
function Benchmark({ p, run, onSaved }: { p: PlanFacts; run: Run; onSaved: (f: PlanFacts) => void }) {
  const [editing, setEditing] = useState(false);
  const cur = p.currency, fmt = (v: number) => formatMoney(v, cur);
  const saveYear = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const year = Number(new FormData(e.currentTarget).get('year'));
    run(api<PlanFacts>('/api/plan/birth-year', { method: 'PUT', body: { year } }).then((f) => { onSaved(f); setEditing(false); }));
  };
  const head = <div className="card-head"><div><h2>Compared with others your age</h2><p>A common rule of thumb: how many years of income you should have saved by each age.</p></div>
    {p.birthYear && !editing && <button className="link" onClick={() => setEditing(true)}>Born {p.birthYear}</button>}</div>;
  if (!p.birthYear || editing) return (
    <section>{head}
      <form className="row" onSubmit={saveYear}>
        <label>Your birth year <input name="year" type="number" inputMode="numeric" min={1900} max={new Date().getFullYear() - 14} defaultValue={p.birthYear ?? ''} required style={{ width: 110 }} /></label>
        <button className="primary">Compare</button>
        {editing && <button type="button" className="link" onClick={() => setEditing(false)}>Cancel</button>}
      </form>
      <p className="muted small">Stays on this computer, like everything in Keel.</p>
    </section>
  );
  if (p.income <= 0) return <section>{head}<p className="muted">Needs at least one complete month with income.</p></section>;

  const age = new Date().getFullYear() - p.birthYear, yearly = p.income * 12;
  const worth = p.start.growing + p.start.flat, times = benchmarkMultiple(age), target = Math.round(times * yearly);
  const share = target > 0 ? worth / target : 1;
  const status = (have: number, need: number) => have >= need ? ['ahead', 'pos'] : have >= need * 0.75 ? ['close', 'warn'] : ['behind', 'neg'];
  const [word, tone] = status(worth, target);
  const rate = p.pace.saved / p.income;
  const ahead = BENCHMARK_AGES.filter((a) => a > age).slice(0, 4).map((a) => {
    const need = Math.round(benchmarkMultiple(a) * yearly), have = atPace(p.start, p.pace, a - age);
    return { age: a, need, have, status: status(have, need) };
  });
  const max = Math.max(1, ...ahead.flatMap((m) => [m.need, m.have]));
  return (
    <section className="benchmark">
      {head}
      <div className="bench-now">
        <Ring share={share} size={96} color={`var(--${tone === 'pos' ? 'pos' : tone === 'warn' ? 'warn' : 'neg'})`} label="Of the guideline for your age" />
        <div>
          <p className="bench-line">At {age}, the guideline is <b>{times.toFixed(1).replace(/\.0$/, '')}× your yearly income</b>: {fmt(target)}. You have {fmt(worth)}{target > 0 ? <>: <b className={tone}>{Math.round(share * 100)} %</b> of it, {word}.</> : '.'}</p>
          <div className="bench-stats">
            <div><span>Yearly income</span><b>{fmt(yearly)}</b><small>take-home, 12 × typical month</small></div>
            <div><span>You save</span><b className={rate >= SAVINGS_RATE_GUIDE ? 'pos' : rate >= SAVINGS_RATE_GUIDE * 0.66 ? 'warn' : 'neg'}>{Math.round(rate * 100)} %</b><small>guideline {Math.round(SAVINGS_RATE_GUIDE * 100)} % of income</small></div>
          </div>
        </div>
      </div>
      {ahead.length > 0 && <>
        <h3>At your current pace</h3>
        <ul className="bench-ages">
          {ahead.map((m) => (
            <li key={m.age}>
              <span className="bench-age">{m.age}</span>
              <span className="bench-bars" aria-hidden="true">
                <span className="bench-need" style={{ width: `${(m.need / max) * 100}%` }} />
                <span className={`bench-have ${m.status[1]}`} style={{ width: `${(Math.max(0, m.have) / max) * 100}%` }} />
              </span>
              <span className="num bench-vals">{fmt(m.have)}<small>of {fmt(m.need)}</small></span>
              <span className={`bench-status ${m.status[1]}`}>{m.status[0]}</span>
            </li>
          ))}
        </ul>
        <p className="muted small bench-legend"><span className="bench-key k-need" /> guideline <span className="bench-key k-have" /> you, at today&apos;s pace and {Math.round(p.pace.rate * 100)} % a year on investments</p>
      </>}
      <p className="muted small">Rule of thumb from Fidelity (1× by 30, 3× by 40, 6× by 50, 10× by 67), with your income held flat. It counts your whole net worth against take-home pay; the guideline uses gross pay, so the real bar is somewhat higher. Pensions Keel does not know about are missing: add them in Accounts.</p>
    </section>
  );
}

const atPace = (start: Start, pace: Assumptions, years: number) => project(start, { ...pace, years, oneOff: null }).at(-1)!.total;

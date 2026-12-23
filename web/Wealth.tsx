// Net worth over time, what the ledger cannot see (property, pensions, valuables, debts), and recurring payments.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Estimate, ManualItem, ManualKind, Valuation } from '../src/core/manual.ts';
import type { Expected } from '../src/core/expected.ts';
import type { LeftToSpend } from '../src/core/leftToSpend.ts';
import type { WorthDay } from '../src/core/networth.ts';
import type { Recurring } from '../src/core/recurring.ts';
import { formatMoney, parseAmount, toDecimal } from '../src/core/money.ts';
import { api, useDataVersion } from './api.ts';
import { BarLineChart } from './charts.tsx';
import { Avatar } from './ui.tsx';

type Run = (p: Promise<unknown>) => void;
const today = () => new Date().toLocaleDateString('en-CA');
const date = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const amountOf = (text: string, currency: string) => { const s = text.trim(); return parseAmount(s, s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.', currency); };

export const KINDS: { kind: ManualKind; label: string; debt: boolean; hint?: string }[] = [
  { kind: 'property', label: 'Property', debt: false, hint: 'A home, flat or holiday home; estimated from official prices' },
  { kind: 'vehicle', label: 'Vehicle', debt: false, hint: 'A car, motorbike or boat; estimated from its age' },
  { kind: 'pension', label: 'Pension', debt: false, hint: 'Pension savings' },
  { kind: 'valuables', label: 'Valuables', debt: false, hint: 'Watches, jewellery, art, collectibles' },
  { kind: 'other_asset', label: 'Other asset', debt: false, hint: 'A business stake, money owed to you, cash' },
  { kind: 'mortgage', label: 'Mortgage', debt: true },
  { kind: 'loan', label: 'Loan', debt: true },
  { kind: 'credit_card', label: 'Credit card debt', debt: true },
  { kind: 'other_debt', label: 'Other debt', debt: true },
];
const kindOf = (k: ManualKind) => KINDS.find((x) => x.kind === k)!;

type EstimateOptions = { regions: Record<string, string>; categories: Record<string, string> };
const DEFAULT_ESTIMATE: Partial<Record<ManualKind, Estimate>> = {
  property: { method: 'dk_property', region: '000', category: '2103' },
  vehicle: { method: 'depreciation', rate: 0.15 },
};
const describe = (e: Estimate, o: EstimateOptions | null) => e.method === 'dk_property'
  ? `Danmarks Statistik's price index · ${o?.categories[e.category] ?? ''} · ${o?.regions[e.region] ?? ''}`
  : `${Math.round(e.rate * 100)} % less each year`;

/** How Keel estimates an item: off, or the price index (region and type) for property, or a yearly loss for a vehicle. */
function EstimateFields({ kind, value, onChange, options }: { kind: ManualKind; value: Estimate | null; onChange: (e: Estimate | null) => void; options: EstimateOptions | null }) {
  const base = DEFAULT_ESTIMATE[kind];
  if (!base) return null;
  return (
    <div className="estimate-fields">
      <label className="estimate-toggle">
        <input type="checkbox" role="switch" className="switch" checked={!!value} onChange={(e) => onChange(e.target.checked ? base : null)} />
        <span>{kind === 'property' ? 'Keep it up to date from official house prices (Denmark)' : 'Lower its value a little each year'}</span>
      </label>
      {value?.method === 'dk_property' && options && <>
        <select aria-label="Type" value={value.category} onChange={(e) => onChange({ ...value, category: e.target.value })}>
          {Object.entries(options.categories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Area" value={value.region} onChange={(e) => onChange({ ...value, region: e.target.value })}>
          {Object.entries(options.regions).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </>}
      {value?.method === 'depreciation' && <label>Per year <input inputMode="decimal" size={3} value={Math.round(value.rate * 100)} aria-label="Loss per year in percent"
        onChange={(e) => onChange({ ...value, rate: Math.min(50, Math.max(0, Number(e.target.value) || 0)) / 100 })} /> %</label>}
    </div>
  );
}

/** The asset classes ticked off in Settings ("What you hold"). */
export function useHiddenClasses(): string[] {
  const [hidden, setHidden] = useState<string[]>([]);
  const version = useDataVersion();
  useEffect(() => { api<{ hidden: string[] }>('/api/settings/holdings').then((r) => setHidden(r.hidden)).catch(() => {}); }, [version]);
  return hidden;
}

const CLASSES: { id: string; label: string; hint?: string }[] = [
  { id: 'securities', label: 'Securities and crypto', hint: 'Through Parqet, a broker, exchange or wallet' },
  { id: 'metals', label: 'Gold and silver', hint: 'Bars and coins you keep yourself' },
  ...KINDS.filter((k) => !k.debt).map((k) => ({ id: k.kind, label: k.label, hint: k.hint })),
];

/** Settings: which kinds of assets you hold, so Keel only offers those. */
export function HoldSettings({ run }: { run: Run }) {
  const hidden = useHiddenClasses();
  const toggle = (id: string) => run(api('/api/settings/holdings', { method: 'PUT', body: { hidden: hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id] } }));
  return (
    <section>
      <div className="card-head"><div><h2>What you hold</h2><p>Keel offers only what you switch on. Anything already recorded stays visible.</p></div></div>
      <div className="hold-grid">
        {CLASSES.map((c) => (
          <label key={c.id} className="hold-option">
            <span><b>{c.label}</b>{c.hint && <small>{c.hint}</small>}</span>
            <input type="checkbox" role="switch" className="switch" checked={!hidden.includes(c.id)} onChange={() => toggle(c.id)} />
          </label>
        ))}
      </div>
    </section>
  );
}

/** Assets you value yourself (property, vehicles, pensions, valuables, ...) and what you owe. Both count in net worth. */
export function ManualItems({ run }: { run: Run }) {
  const [items, setItems] = useState<ManualItem[]>([]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [history, setHistory] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<ManualKind | ''>('');
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [options, setOptions] = useState<EstimateOptions | null>(null);
  const version = useDataVersion();
  const hidden = useHiddenClasses();
  useEffect(() => { api<EstimateOptions>('/api/estimates/options').then(setOptions).catch(() => {}); }, []);
  // A type is offered when switched on in Settings or when you already have one.
  const offered = KINDS.filter((k) => k.debt || !hidden.includes(k.kind) || items.some((m) => m.kind === k.kind));
  const chosen: ManualKind = kind || offered[0]!.kind;
  const pick = (k: ManualKind) => { setKind(k); setEstimate(DEFAULT_ESTIMATE[k] ?? null); };
  const done = (r: { estimateFailed?: string | null }) => { if (r.estimateFailed) setError(`Saved. The estimate could not be updated: ${r.estimateFailed}`); };
  const load = useCallback(() => run(api<ManualItem[]>('/api/manual').then(setItems)), []);
  useEffect(load, [load, version]);

  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setError('');
    const form = e.currentTarget, f = new FormData(form), currency = String(f.get('currency')).toUpperCase();
    try {
      done(await api<{ estimateFailed: string | null }>('/api/manual', { body: { name: f.get('name'), kind: chosen, value: amountOf(String(f.get('value')), currency), currency, asOf: f.get('asOf'), estimate: DEFAULT_ESTIMATE[chosen] ? estimate : null } }));
      form.reset(); setAdding(false); setKind(''); load();
    } catch (err) { setError((err as Error).message); }
  };
  const revalue = async (e: FormEvent<HTMLFormElement>, m: ManualItem) => {
    e.preventDefault(); setError('');
    const f = new FormData(e.currentTarget);
    try {
      done(await api<{ estimateFailed: string | null }>(`/api/manual/${m.id}`, { method: 'PUT', body: { value: amountOf(String(f.get('value')), m.currency), asOf: f.get('asOf') } }));
      setEditing(null); load();
    } catch (err) { setError((err as Error).message); }
  };
  const remove = (m: ManualItem) => { if (confirm(`Remove "${m.name}" from Keel?`)) run(api(`/api/manual/${m.id}`, { method: 'DELETE' }).then(load)); };

  return (
    <section>
      <div className="card-head">
        <div><h2>Other assets and debts</h2><p>Property, a car, pensions, valuables, or what you owe. Update the value now and then.</p></div>
        <button onClick={() => { setAdding(!adding); setError(''); if (!adding) pick(offered[0]!.kind); }}>{adding ? 'Close' : 'Add'}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {items.length > 0 && (
        <ul className="list">
          {items.map((m) => {
            const k = kindOf(m.kind);
            return (
              <li key={m.id} className="item">
                <Avatar name={m.name} />
                <div className="item-main">
                  <div className="item-title">{m.name}</div>
                  <div className="item-sub"><span>{k.label}</span><span>· {m.estimated ? 'estimated for' : 'as of'} {date(m.asOf)}</span>
                    {m.valuations > 1 && m.value !== m.first && <span className={(m.value > m.first) !== k.debt ? 'pos' : 'neg'}>
                      · {k.debt ? (m.value < m.first ? `${formatMoney(m.first - m.value, m.currency)} paid off` : `${formatMoney(m.value - m.first, m.currency)} more owed`)
                        : `${m.value > m.first ? '+' : ''}${formatMoney(m.value - m.first, m.currency)}${m.first > 0 ? ` (${m.value > m.first ? '+' : ''}${Math.round(((m.value - m.first) / m.first) * 100)} %)` : ''}`} since {date(m.firstAsOf)}</span>}
                    {' · '}<button className="link" onClick={() => setEditing(editing === m.id ? null : m.id)}>Update</button>
                    {' · '}<button className="link" aria-expanded={history === m.id} onClick={() => setHistory(history === m.id ? null : m.id)}>History{m.valuations > 1 ? ` (${m.valuations})` : ''}</button>
                    {' · '}<button className="link" onClick={() => remove(m)}>Remove</button></div>
                  {editing === m.id && (
                    <form className="row" onSubmit={(e) => void revalue(e, m)}>
                      <label>{k.debt ? 'Still owed' : 'Value'} <input name="value" inputMode="decimal" defaultValue={toDecimal(m.value, m.currency)} required size={12} /></label>
                      <label>As of <input name="asOf" type="date" defaultValue={today()} required /></label>
                      <button className="primary">Save</button>
                    </form>
                  )}
                  {history === m.id && <ValueHistory item={m} debt={k.debt} run={run} onChange={load} options={options} onError={setError} />}
                </div>
                <div className="item-end"><b className={k.debt ? 'neg' : ''} title={m.estimated ? 'Estimated by Keel' : undefined}>{m.estimated && '≈ '}{formatMoney(k.debt ? -m.value : m.value, m.currency)}</b>{m.estimated && <small className="muted">estimate</small>}</div>
              </li>
            );
          })}
        </ul>
      )}
      {adding && (
        <form className="row add-form" onSubmit={(e) => void add(e)}>
          <input name="name" aria-label="Name" placeholder="Name, e.g. Flat in Aarhus" required maxLength={100} />
          <select aria-label="Kind" value={chosen} onChange={(e) => pick(e.target.value as ManualKind)}>
            {offered.some((k) => !k.debt) && <optgroup label="What you own">{offered.filter((k) => !k.debt).map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</optgroup>}
            <optgroup label="What you owe">{offered.filter((k) => k.debt).map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</optgroup>
          </select>
          <label>{kindOf(chosen).debt ? 'Amount owed' : DEFAULT_ESTIMATE[chosen] ? 'What you paid, or its value' : 'Value'} <input name="value" inputMode="decimal" placeholder="250000" required size={12} /></label>
          <input name="currency" defaultValue={items[0]?.currency ?? (DEFAULT_ESTIMATE[chosen]?.method === 'dk_property' ? 'DKK' : 'EUR')} maxLength={3} size={4} aria-label="Currency" required />
          <label>{DEFAULT_ESTIMATE[chosen] ? 'On' : 'As of'} <input name="asOf" type="date" defaultValue={today()} required /></label>
          <EstimateFields kind={chosen} value={estimate} onChange={setEstimate} options={options} />
          <button className="primary">Add</button>
          {offered.every((k) => k.debt || k.kind === 'other_asset') && hidden.length > 0 && <p className="muted small full">Property, vehicles, pensions and valuables are switched off. Switch on what you hold in Settings, under What you hold.</p>}
        </form>
      )}
    </section>
  );
}

/** Every valuation of one item: a line once there are two, and the list, where a wrong entry can be removed. */
function ValueHistory({ item, debt, run, onChange, options, onError }: { item: ManualItem; debt: boolean; run: Run; onChange: () => void; options: EstimateOptions | null; onError: (e: string) => void }) {
  const [changing, setChanging] = useState<Estimate | null | undefined>(undefined); // undefined: not editing the estimate
  const [values, setValues] = useState<Valuation[] | null>(null);
  const load = useCallback(() => run(api<Valuation[]>(`/api/manual/${item.id}/values`).then(setValues)), [item.id]);
  useEffect(load, [load, item.value, item.asOf, item.valuations]);
  if (!values) return null;
  const fmt = (v: number) => formatMoney(v, item.currency);
  const saveEstimate = (e: Estimate | null) => run(api<{ estimateFailed: string | null }>(`/api/manual/${item.id}/estimate`, { method: 'PUT', body: { estimate: e } })
    .then((r) => { if (r.estimateFailed) onError(`The estimate could not be updated: ${r.estimateFailed}`); setChanging(undefined); load(); onChange(); }));
  const remove = (v: Valuation) => { if (confirm(`Remove the value of ${fmt(v.value)} from ${date(v.asOf)}?`)) run(api(`/api/manual/${item.id}/values/${v.asOf}`, { method: 'DELETE' }).then(() => { load(); onChange(); })); };
  return (
    <div className="value-history">
      {DEFAULT_ESTIMATE[item.kind] && (changing === undefined
        ? <p className="small estimate-line">{item.estimate ? <>Estimated from {describe(item.estimate, options)}, starting from your newest own value. <button className="link" onClick={() => setChanging(item.estimate)}>Change</button> · <button className="link" onClick={() => saveEstimate(null)}>Stop estimating</button></>
          : <>Not estimated: only your own values. <button className="link" onClick={() => setChanging(DEFAULT_ESTIMATE[item.kind]!)}>Estimate it</button></>}</p>
        : <div className="row"><EstimateFields kind={item.kind} value={changing} onChange={setChanging} options={options} />
            <button className="primary" onClick={() => saveEstimate(changing)}>Save</button><button onClick={() => setChanging(undefined)}>Cancel</button></div>)}
      {values.length > 1 ? <BarLineChart
        rows={values.map((v) => ({ label: date(v.asOf).replace(/^\d+\.? /, ''), title: date(v.asOf), values: { value: v.value } }))}
        bars={[]} line={{ key: 'value', label: debt ? 'Owed' : 'Value', color: 'var(--text)' }}
        format={fmt} tick={(v) => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(Number(toDecimal(Math.round(v), item.currency)))} height={140} />
        : <p className="muted small">One value so far. Each update adds a point; set "As of" to an earlier day to add past values, such as what you paid.</p>}
      <ul className="value-list">
        {[...values].reverse().filter((v, i) => v.source === 'you' || i === 0).map((v) => ( // the chart shows every estimate; the list your own values and the newest
          <li key={v.asOf} className={v.source === 'estimate' ? 'estimate' : undefined}><span>{date(v.asOf)}{v.source === 'estimate' && <small> · estimate</small>}</span><b>{v.source === 'estimate' && '≈ '}{fmt(v.value)}</b>
            {v.source === 'you' && values.filter((x) => x.source === 'you').length > 1 ? <button className="icon" aria-label={`Remove the value from ${date(v.asOf)}`} title="Remove" onClick={() => remove(v)}>×</button> : <span className="icon-space" />}</li>
        ))}
      </ul>
    </div>
  );
}

/** Net worth per day Keel ran, from the figures it records. Long histories show the last figure of each month. */
export function WorthHistory({ currency }: { currency: string }) {
  const [days, setDays] = useState<WorthDay[] | null>(null);
  const version = useDataVersion();
  useEffect(() => { api<WorthDay[]>('/api/networth/history').then(setDays).catch(() => setDays([])); }, [version]);
  if (!days) return null;
  const same = days.filter((d) => d.currency === currency);
  const points = same.length > 90 ? [...new Map(same.map((d) => [d.day.slice(0, 7), d])).values()] : same;
  const fmt = (v: number) => formatMoney(v, currency);
  if (points.length < 2) return <p className="muted small">Keel records your net worth each day it runs; the chart of how it changes starts tomorrow.</p>;
  const first = points[0]!, last = points.at(-1)!;
  return (
    <>
      <p className="muted small">{last.total >= first.total ? '+' : ''}{fmt(last.total - first.total)} since {date(first.day)}</p>
      <BarLineChart
        rows={points.map((d) => ({ label: date(d.day).replace(/ \d{4}$/, ''), title: date(d.day), values: { total: d.total } }))}
        bars={[]} line={{ key: 'total', label: 'Net worth', color: 'var(--text)' }}
        format={fmt} tick={(v) => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(Number(toDecimal(Math.round(v), currency)))} height={200} />
    </>
  );
}

const CADENCE: Record<Recurring['cadence'], string> = { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Every quarter', yearly: 'Yearly' };

/** What can still be spent before the next salary. The figure opens to show how it was worked out. */
export function LeftToSpendCard({ run, onTransactions }: { run: Run; onTransactions: () => void }) {
  const [l, setL] = useState<LeftToSpend | null>(null);
  const version = useDataVersion();
  useEffect(() => run(api<LeftToSpend>('/api/left-to-spend').then(setL)), [version]);
  if (!l) return null;
  const fmt = (v: number) => formatMoney(v, l.currency);
  if (!l.payday || l.left === null) return (
    <section className="left-to-spend">
      <h2>Left to spend until payday</h2>
      {!l.payday
        ? <p className="muted small">Keel finds no regular salary, so it does not guess when your next payday is. It looks for income with the category Salary that came at least three times in a steady rhythm. <button className="link" onClick={onTransactions}>Open Transactions</button></p>
        : <p className="muted small">Keel does not know the balance of {l.unknown.join(', ') || 'an account you pay from'} yet, so it cannot work this out. Sync your bank in Accounts.</p>}
    </section>
  );
  const row = (key: string, name: string, sub: string, amount: number) => (
    <li key={key} className="item no-icon"><div className="item-main"><div className="item-title">{name}</div><div className="item-sub">{sub}</div></div><div className="item-end"><b>{fmt(amount)}</b></div></li>
  );
  return (
    <section className="left-to-spend">
      <details>
        <summary>
          <span><h2>Left to spend until payday</h2>
            <small>{l.payday.late ? `${l.payday.name} was expected by now and is not booked yet` : `Next salary around ${date(l.payday.day)}`}<span className="how"> · How it is worked out</span></small></span>
          <b className={`figure${l.left < 0 ? ' neg' : ''}`}>{fmt(l.left)}</b>
        </summary>
        <ul className="list">
          {l.accounts.map((a, i) => row(`a${i}`, a.name, a.at ? `Balance as of ${date(a.at.slice(0, 10))}` : 'Balance', a.balance))}
          {l.goals.map((g, i) => row(`g${i}`, g.name, 'Set aside for a goal', -g.amount))}
          {l.payments.map((p, i) => row(`p${i}`, p.name, `${p.byHand ? 'Entered by you' : 'Regular payment'}, expected ${date(p.day)}`, p.amount))}
          <li className="item no-icon total"><div className="item-main"><div className="item-title">Left to spend</div></div><div className="item-end"><b>{fmt(l.left)}</b></div></li>
        </ul>
        {l.payments.length === 0 && <p className="muted small">No payment is due before then.</p>}
        {l.notPaidFrom.length > 0 && <p className="muted small">Not counted, because you do not pay from it: {l.notPaidFrom.join(', ')}.</p>}
        {l.unknown.length > 0 && <p className="muted small">Not counted, because the balance or exchange rate is missing: {l.unknown.join(', ')}.</p>}
        <p className="muted small">Groceries and other everyday spending still come out of this. Other income you expect is not added.</p>
      </details>
    </section>
  );
}

const daysFrom = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA');
const EVERY: Record<Expected['every'], string> = { 0: 'Once', 1: 'Monthly', 3: 'Every quarter', 6: 'Every six months', 12: 'Yearly' };

/** Adds or changes a payment entered by hand. */
function ExpectedForm({ item, currency, onDone }: { item?: Expected; currency: string; onDone: () => void }) {
  const [error, setError] = useState('');
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setError('');
    const f = new FormData(e.currentTarget), cur = String(f.get('currency')).toUpperCase();
    try {
      await api(item ? `/api/expected/${item.id}` : '/api/expected', { method: item ? 'PUT' : 'POST', body: { name: f.get('name'), amount: Math.abs(amountOf(String(f.get('amount')), cur)), currency: cur, dueOn: f.get('dueOn'), every: Number(f.get('every')) } });
      onDone();
    } catch (err) { setError((err as Error).message); }
  };
  return (
    <form className="row add-form" onSubmit={(e) => void save(e)}>
      <label>Name on the booking <input name="name" placeholder="e.g. Linden Insurance" defaultValue={item?.name} required maxLength={100} /></label>
      <label>Amount <input name="amount" inputMode="decimal" placeholder="480" defaultValue={item && toDecimal(item.amount, item.currency)} required size={9} /></label>
      <input name="currency" defaultValue={item?.currency ?? currency} maxLength={3} size={4} aria-label="Currency" required />
      <label>Next due <input name="dueOn" type="date" min={daysFrom(-31)} defaultValue={item?.next ?? today()} required /></label>
      <label>How often <select name="every" defaultValue={item?.every ?? 12}>{Object.entries(EVERY).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
      <button className="primary">{item ? 'Save' : 'Add payment'}</button>
      {error && <p className="error full" role="alert">{error}</p>}
      <p className="muted small full">Keel recognises the booking by this name and an amount within 20 %, and then stops expecting it.</p>
    </form>
  );
}

/** Payments and income that come back on a steady rhythm, found in the bookings, and payments the person expects. */
export function RecurringCard({ run, currency }: { run: Run; currency: string }) {
  const [items, setItems] = useState<Recurring[] | null>(null);
  const [expected, setExpected] = useState<Expected[]>([]);
  const [open, setOpen] = useState<number | 'new' | null>(null);
  const version = useDataVersion();
  useEffect(() => run(Promise.all([api<Recurring[]>('/api/recurring'), api<Expected[]>('/api/expected')]).then(([r, e]) => { setItems(r); setExpected(e); })), [version]);
  if (!items) return null;
  const mine = items.filter((r) => r.currency === currency);
  const out = -mine.filter((r) => r.monthly < 0).reduce((n, r) => n + r.monthly, 0);
  const inn = mine.filter((r) => r.monthly > 0).reduce((n, r) => n + r.monthly, 0);
  const soon = [...items.filter((r) => r.monthly < 0), ...expected].filter((r) => r.next && r.next >= today() && Date.parse(r.next) - Date.now() <= 7 * 86_400_000).length;
  return (
    <section id="regular-payments">
      <div className="card-head"><div style={{ flex: '1 1 0' }}>
        <h2>Regular payments</h2>
        <p>{items.length === 0 ? 'Nothing recurring found yet; it shows up after a few months of bookings.'
          : `${formatMoney(out, currency)} a month goes out on a steady rhythm, ${formatMoney(inn, currency)} comes in.${soon ? ` ${soon} due in the next 7 days.` : ''}`}</p>
      </div><button onClick={() => setOpen(open === 'new' ? null : 'new')}>{open === 'new' ? 'Close' : 'Add'}</button></div>
      {open === 'new' && <ExpectedForm currency={currency} onDone={() => setOpen(null)} />}
      {items.length + expected.length > 0 && (
        <ul className="list">
          {expected.map((p) => (
            <li key={p.id} className="item">
              <Avatar name={p.name} />
              <div className="item-main">
                <div className="item-title">{p.name}</div>
                <div className="item-sub">
                  <span>{EVERY[p.every]}</span><span>· entered by you</span>
                  {p.next && <span>· {p.next < today() ? `expected ${date(p.next)}, not booked yet` : `next ${date(p.next)}`}</span>}
                  {p.paid && <span>· paid {date(p.paid.day)}</span>}
                  {p.next && p.next <= daysFrom(14) && <>{' · '}<button className="link" onClick={() => run(api(`/api/expected/${p.id}/paid`, { method: 'POST' }))}>Mark as paid</button></>}
                  {p.next && <>{' · '}<button className="link" onClick={() => setOpen(open === p.id ? null : p.id)}>Change</button></>}
                  {' · '}<button className="link" onClick={() => { if (confirm(`Remove "${p.name}"?`)) run(api(`/api/expected/${p.id}`, { method: 'DELETE' })); }}>Remove</button>
                </div>
                {open === p.id && <ExpectedForm item={p} currency={currency} onDone={() => setOpen(null)} />}
              </div>
              <div className="item-end"><b>{formatMoney(-p.amount, p.currency)}</b></div>
            </li>
          ))}
          {items.map((r) => (
            <li key={`${r.name}|${r.currency}|${r.amount < 0}`} className="item">
              <Avatar name={r.name} />
              <div className="item-main">
                <div className="item-title">{r.name}</div>
                <div className="item-sub">
                  <span>{CADENCE[r.cadence]}</span>{r.category && <span>· {r.category}</span>}<span>· {r.next < today() ? `expected ${date(r.next)}, not booked yet` : `next ≈ ${date(r.next)}`}</span>
                  {r.previous !== null && <span className={Math.abs(r.amount) > Math.abs(r.previous) && r.amount < 0 ? 'neg' : ''}>· was {formatMoney(r.previous, r.currency)}</span>}
                </div>
              </div>
              <div className="item-end">
                <b className={r.amount < 0 ? '' : 'pos'}>{formatMoney(r.amount, r.currency)}</b>
                {r.cadence !== 'monthly' && <small className="muted">≈ {formatMoney(r.monthly, r.currency)} a month</small>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

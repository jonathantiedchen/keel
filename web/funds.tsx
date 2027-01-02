import { useEffect, useState, type FormEvent } from 'react';
import type { FundStatus } from '../src/connectors/fundfacts.ts';
import type { Inside } from '../src/ai/funds.ts';
import { formatMoney } from '../src/core/money.ts';
import { api, useDataVersion } from './api.ts';
import { BarList } from './charts.tsx';
import { Info } from './feedback.tsx';
import { Fold } from './ui.tsx';

type Run = (p: Promise<unknown>) => void;
const pct = (v: number) => `${v.toFixed(v < 10 ? 1 : 0)} %`;

/** Settings: the optional FundFacts key, with which Keely gets full fund reports. */
export function FundKey({ run }: { run: Run }) {
  const [s, setS] = useState<FundStatus | null>(null);
  useEffect(() => { run(api<FundStatus>('/api/funds').then(setS)); }, []);
  if (!s) return null;
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    run(api<FundStatus>('/api/funds/key', { method: 'PUT', body: { apiKey: String(new FormData(e.currentTarget).get('apiKey')) } }).then(setS));
  };
  const remove = () => { if (confirm('Remove the FundFacts key? The saved fund reports are deleted too.')) run(api<FundStatus>('/api/funds/key', { method: 'DELETE' }).then(setS)); };
  return (<Fold title="Fund reports" text="Optional: full reports for your funds, from FundFacts." state={s.keyHint ? 'Key saved' : 'No key'}>
    {s.keyHint ? <p className="muted small">{s.left && `${s.left.remaining} of ${s.left.limit} lookups left this month. `}Key {s.keyHint} · <button type="button" className="link" onClick={remove}>Remove key</button></p> : <>
      <p className="muted small">Without a key, Keely looks funds up on the web. With one, it works from full reports and tells you how much your funds overlap. A free account gives you 5 lookups a month. <a href="https://fundfactsapi.com/pricing" target="_blank" rel="noreferrer">Get a free key ↗</a></p>
      <form className="row" onSubmit={save}>
        <input name="apiKey" type="password" required size={34} autoComplete="off" placeholder="FundFacts key" aria-label="FundFacts key" />
        <button>Save key</button>
      </form>
    </>}
    <p className="muted small">FundFacts reads the fund companies&apos; own documents. Keely gets a report there only after your Yes, and Keel saves it. Only the ISIN or the words Keely searches a fund with are sent, never what you hold or what it is worth. FundFacts keeps a log of them.</p>
  </Fold>);
}

/** The companies behind everything held: through all funds with a saved report, and directly. */
export function InsideFunds({ run }: { run: Run }) {
  const [d, setD] = useState<Inside | null>(null);
  const version = useDataVersion();
  useEffect(() => { run(api<Inside | null>('/api/funds/inside').then(setD)); }, [version]);
  if (!d) return null;
  const { compared: c, missing } = d;
  return (
    <section>
      <div className="card-head"><div>
        <h2>Inside your funds <Info>Funds list only their largest holdings, so you own at least this much of each company. Shares you hold directly are added.</Info></h2>
        <p>The least you own of each company through all your funds together, as a share of your securities.</p>
      </div></div>
      <BarList format={(v) => `${v.toFixed(1)} %`} items={d.companies.slice(0, 10).map((x, i) => ({ id: String(i), label: x.name, value: x.share * 100, sub: `${formatMoney(x.value, d.currency)} · ${[...(x.direct ? ['directly'] : []), ...(x.via.length > 2 ? [`${x.via.length} funds`] : x.via)].join(' and ')}` }))} />
      <p className="muted small">From {c.funds} {c.funds === 1 ? 'fund' : 'funds'} with a saved report. Their listed holdings make up {pct((c.listed / c.value) * 100)} of what you have in them.{missing.length > 0 && ` Not included, because no holdings are saved: ${missing.join(', ')}.`}</p>
    </section>
  );
}

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { FundReport, FundStatus } from '../src/connectors/fundfacts.ts';
import { api } from './api.ts';
import { BarList } from './charts.tsx';
import { shortDate } from './dates.ts';
import { Info } from './feedback.tsx';

type Run = (p: Promise<unknown>) => void;
const pct = (v: number) => `${v.toFixed(v < 10 ? 1 : 0)} %`;
const bars = (rows: { name: string; weight: number }[]) => rows.map((r, i) => ({ id: String(i), label: r.name, value: r.weight }));

/** A report on any fund, by ISIN. `asked` comes from a position: its saved report opens, or it is looked up. */
export function FundLookup({ run, asked }: { run: Run; asked: { isin: string } | null }) {
  const [s, setS] = useState<FundStatus | null>(null);
  const [isin, setIsin] = useState('');
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState('');
  const card = useRef<HTMLElement>(null);
  useEffect(() => { run(api<FundStatus>('/api/funds').then(setS)); }, []);
  const lookUp = (code: string) => {
    setBusy(code);
    run(api<FundStatus>(`/api/funds/${encodeURIComponent(code)}`, { method: 'POST' }).then((r) => { setS(r); setOpen(code); setIsin(''); }).finally(() => setBusy('')));
  };
  const show = (code: string) => { if (s?.reports.some((r) => r.isin === code)) setOpen(code); else lookUp(code); };
  useEffect(() => {
    if (!asked || !s) return;
    card.current?.scrollIntoView({ block: 'start' });
    if (s.keyHint && !busy) show(asked.isin); else setIsin(asked.isin);
  }, [asked]);
  if (!s) return null;
  const report = s.reports.find((r) => r.isin === open);

  const saveKey = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    run(api<FundStatus>('/api/funds/key', { method: 'PUT', body: { apiKey: String(new FormData(e.currentTarget).get('apiKey')) } }).then(setS));
  };
  const removeKey = () => { if (confirm('Remove the FundFacts key? The saved fund reports are deleted too.')) run(api<FundStatus>('/api/funds/key', { method: 'DELETE' }).then(setS)); };
  const remove = (r: FundReport) => { if (confirm(`Delete the report on ${r.name}? Opening it again uses a lookup.`)) run(api<FundStatus>(`/api/funds/${r.isin}`, { method: 'DELETE' }).then(setS)); };

  return (
    <section ref={card} className="fund-lookup">
      <div className="card-head"><div>
        <h2>Look up a fund <Info>Keel sends only the ISIN to FundFacts, never what you hold or what it is worth. FundFacts keeps a log of the funds you look up. Reports are saved, so opening one again costs no lookup.</Info></h2>
        <p>What a fund or ETF costs, how risky it is and what is in it.</p>
      </div></div>
      {!s.keyHint ? <>
        <p className="muted">The data comes from FundFacts. A free account gives you 5 lookups a month. Create a key there and paste it here.</p>
        <form className="row" onSubmit={saveKey}>
          <input name="apiKey" type="password" required size={34} autoComplete="off" placeholder="FundFacts key" aria-label="FundFacts key" />
          <button>Save key</button>
        </form>
        <p className="muted small"><a href="https://fundfactsapi.com/pricing" target="_blank" rel="noreferrer">Get a free key ↗</a></p>
      </> : <>
        <form className="row" onSubmit={(e) => { e.preventDefault(); show(isin.trim().toUpperCase()); }}>
          <input value={isin} onChange={(e) => setIsin(e.target.value)} required pattern="\s*[A-Za-z]{2}[A-Za-z0-9]{9}[0-9]\s*" title="12 characters, such as IE00B4L5Y983" placeholder="ISIN, such as IE00B4L5Y983" aria-label="ISIN of the fund" autoComplete="off" spellCheck={false} />
          <button disabled={!!busy}>{busy ? 'Looking up…' : 'Look up'}</button>
        </form>
        {busy ? <p role="status">Looking up {busy}. The first time, this can take three minutes. You can keep using Keel.</p>
          : <p className="muted small">{s.left && `${s.left.remaining} of ${s.left.limit} lookups left this month. `}Key {s.keyHint} · <button type="button" className="link" onClick={removeKey}>Remove key</button></p>}
        {s.reports.length > 0 && <div className="row fund-saved" role="group" aria-label="Saved reports">
          {s.reports.map((r) => <button key={r.isin} type="button" aria-pressed={r.isin === open} onClick={() => setOpen(r.isin === open ? '' : r.isin)}>{r.name}</button>)}
        </div>}
        {report && <Report r={report} busy={!!busy} onRefresh={() => lookUp(report.isin)} onRemove={() => remove(report)} />}
      </>}
    </section>
  );
}

function Report({ r, busy, onRefresh, onRemove }: { r: FundReport; busy: boolean; onRefresh: () => void; onRemove: () => void }) {
  const covered = r.holdings.reduce((n, h) => n + h.weight, 0);
  const none = 'Not published.';
  return (
    <article className="fund-report">
      <h3>{r.name}</h3>
      <p className="muted small">{r.isin} · {r.asOf && /^\d{4}-\d{2}-\d{2}$/.test(r.asOf) ? `figures from ${shortDate(r.asOf)}` : 'date of the figures not given'} · looked up {shortDate(r.fetchedAt.slice(0, 10))}</p>
      <div className="stats">
        <div className="stat"><span>Cost per year <Info>The fund takes this from its own assets, so you never see a bill. 0.20 % is 2 per year for every 1,000 invested.</Info></span><b>{r.cost?.replace(/(\d)%/, '$1 %') ?? '–'}</b></div>
        <div className="stat"><span>Risk class <Info>From 1 (lowest) to 7 (highest), a scale every fund sold in the EU has to use. It says how much the price can swing, not whether the fund suits you.</Info></span><b>{r.risk === null ? '–' : `${r.risk} of 7`}</b></div>
        <div className="stat"><span>Fund size</span><b>{r.size ?? '–'}</b></div>
        <div className="stat"><span>Dividends</span><b>{r.distribution === 'Accumulating' ? 'Reinvested' : r.distribution === 'Distributing' ? 'Paid out' : r.distribution ?? '–'}</b></div>
      </div>
      <h4>Strategy</h4>
      <p>{r.goal ?? none}</p>
      {r.index && <p className="muted">Follows or compares itself with: {r.index}</p>}
      {r.swap && <p className="muted">This fund copies its index through a contract with a bank (a swap) and holds other shares as security. {r.holdings.length > 0 ? 'The list shows the index, not those shares.' : 'What is in the index is not published here.'}</p>}
      <div className="fund-parts">
        <div><h4>{r.swap ? 'Largest in the index' : 'Largest holdings'}</h4><BarList items={bars(r.holdings)} format={pct} empty={none} />{r.holdings.length > 0 && <p className="muted small">Together {pct(covered)}. The rest is not listed here.</p>}</div>
        <div><h4>Countries</h4><BarList items={bars(r.countries)} format={pct} empty={none} /></div>
        <div><h4>Sectors</h4><BarList items={bars(r.sectors)} format={pct} empty={none} /></div>
      </div>
      <p className="fund-docs">{r.documents.map((d) => <a key={d.label} href={d.url} target="_blank" rel="noreferrer">{d.label} ↗</a>)}</p>
      <div className="row"><button type="button" disabled={busy} onClick={onRefresh} title="Uses one lookup">Update</button><button type="button" onClick={onRemove}>Delete report</button></div>
      <p className="muted small">Data by <a href="https://fundfactsapi.com" target="_blank" rel="noreferrer">FundFacts</a>, read from the fund company&apos;s documents. If they differ, the official documents count. Not investment advice.</p>
    </article>
  );
}

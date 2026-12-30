import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { FundReport, FundStatus } from '../src/connectors/fundfacts.ts';
import type { Inside } from '../src/ai/funds.ts';
import { formatMoney } from '../src/core/money.ts';
import { api, useDataVersion } from './api.ts';
import { BarList } from './charts.tsx';
import { shortDate } from './dates.ts';
import { Info } from './feedback.tsx';

type Run = (p: Promise<unknown>) => void;
const pct = (v: number) => `${v.toFixed(v < 10 ? 1 : 0)} %`;
const bars = (rows: { name: string; weight: number }[]) => rows.map((r, i) => ({ id: String(i), label: r.name, value: r.weight }));

export type AskKeely = (question: string) => void;
/** Any fund: Keely answers from the web, or with a FundFacts key there is a full report by ISIN. `asked` comes from a position. */
export function FundLookup({ run, asked, onAsk }: { run: Run; asked: { isin: string; name: string } | null; onAsk: AskKeely }) {
  const [web, setWeb] = useState(false); // whether Keely can search the web
  useEffect(() => { api<{ configured: boolean; model: string | null; web: boolean; canSearch: boolean }>('/api/settings/ai').then((a) => setWeb(a.configured && !!a.model && a.web && a.canSearch)).catch(() => {}); }, []);
  const askAbout = (fund: string) => onAsk(`Tell me about this fund: ${fund}. What does it cost, how risky is it, and what is in it?`);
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
    if (!s.keyHint && web) return askAbout([asked.name, asked.isin].filter(Boolean).join(', '));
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

  return (<>
    <InsideFunds run={run} reports={s.reports} />
    <section ref={card} className="fund-lookup">
      <div className="card-head"><div>
        <h2>Look up a fund <Info>{s.keyHint ? 'Keel sends only the ISIN to FundFacts, never what you hold or what it is worth. FundFacts keeps a log of the funds you look up. Reports are saved, so opening one again costs no lookup.' : 'Keely searches the web through your AI provider and links the pages it used. Only the question about the fund goes into the search.'}</Info></h2>
        <p>What a fund or ETF costs, how risky it is and what is in it.</p>
      </div></div>
      {!s.keyHint ? <>
        {web ? <form className="row" onSubmit={(e) => { e.preventDefault(); askAbout(isin.trim()); }}>
          <input value={isin} onChange={(e) => setIsin(e.target.value)} required pattern=".*\S.*" maxLength={120} placeholder="Name or ISIN of a fund" aria-label="Name or ISIN of a fund" autoComplete="off" spellCheck={false} />
          <button>Ask Keely</button>
        </form> : <p className="muted">Keely can look funds up on the web. For that, set up AI in Settings with Anthropic, OpenAI or OpenRouter, and leave web search on.</p>}
        <details className="fund-key"><summary>Add full reports with FundFacts (optional)</summary>
          <p className="muted">FundFacts reads the fund companies&apos; own documents. With a key you get a report here with cost, risk class, holdings and countries, and Keel shows which companies you own through all your funds together. A free account gives you 5 lookups a month.</p>
          <form className="row" onSubmit={saveKey}>
            <input name="apiKey" type="password" required size={34} autoComplete="off" placeholder="FundFacts key" aria-label="FundFacts key" />
            <button>Save key</button>
          </form>
          <p className="muted small"><a href="https://fundfactsapi.com/pricing" target="_blank" rel="noreferrer">Get a free key ↗</a></p>
        </details>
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
  </>);
}

/** The companies behind everything held: through all funds with a saved report, and directly. */
function InsideFunds({ run, reports }: { run: Run; reports: FundReport[] }) {
  const [d, setD] = useState<Inside | null>(null);
  const version = useDataVersion();
  useEffect(() => { run(api<Inside | null>('/api/funds/inside').then(setD)); }, [reports, version]);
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

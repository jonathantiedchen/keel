import { useCallback, useEffect, useState } from 'react';
import type { ReconciliationLink } from '../src/core/reconciliation.ts';
import { formatMoney } from '../src/core/money.ts';
import { api, useDataVersion } from './api.ts';
import { shortDate } from './dates.ts';
import { Info } from './feedback.tsx';

type Review = { candidates: ReconciliationLink[]; confirmed: ReconciliationLink[] };

/** Transfers between your accounts and payments for recorded purchases, confirmed so each event counts once. */
export function Reconciliation({ onCount }: { onCount?: (n: number) => void }) {
  const [data, setData] = useState<Review | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [showLinked, setShowLinked] = useState(false);
  const version = useDataVersion();
  const load = useCallback(async () => { const d = await api<Review>('/api/reconciliation'); setData(d); onCount?.(d.candidates.length); }, []);
  useEffect(() => { void load().catch((e) => setError(e.message)); }, [load, version]);
  const decide = async (l: ReconciliationLink, confirm: boolean) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/api/reconciliation', { body: { kind: l.kind, transactionId: l.transactionId, targetId: l.targetId, confirm } });
      setNotice(confirm ? 'Linked. Totals now count this once.' : l.status === 'confirmed' ? 'Unlinked. Both bookings count on their own again.' : 'Dismissed. This pair will not be suggested again.');
      await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const payments = data?.candidates.filter((l) => l.kind === 'payment') ?? [];
  const clear = payments.filter((l) => !l.ambiguous); // where several pairs are possible, the person picks
  const linkAll = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/api/reconciliation/payments', { body: { pairs: clear.map(({ transactionId, targetId }) => ({ transactionId, targetId })) } });
      setNotice(`Linked ${clear.length} payments. Each now counts once, at your bank.${clear.length < payments.length ? ' The ones left have several possible matches: pick the right one.' : ''}`);
      await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const card = (l: ReconciliationLink) => (
    <li className="item no-icon match" key={`${l.kind}:${l.transactionId}:${l.targetId}`}>
      <div className="item-main">
        <div className="item-title"><span className="tag">{l.kind === 'transfer' ? 'Transfer' : l.kind === 'payment' ? 'Same payment' : 'Purchase'}</span> {l.from} {l.kind === 'payment' ? '=' : '→'} {l.to}</div>
        <div className="item-sub">{shortDate(l.date)}{l.targetDate !== l.date && <> · {l.kind === 'payment' ? 'at the bank' : 'arrived'} {shortDate(l.targetDate)}</>}{(l.targetAmount !== l.amount || l.targetCurrency !== l.currency) && <> · {formatMoney(l.targetAmount, l.targetCurrency)} on the other side</>}</div>
        <div className="muted small">{l.evidence}</div>
      </div>
      <div className="item-end"><b>{formatMoney(Math.abs(l.amount), l.currency)}</b></div>
      <div className="match-actions">
        {l.status === 'suggested' && <button disabled={busy} onClick={() => void decide(l, true)}>Link</button>}
        <button className="quiet" disabled={busy} onClick={() => void decide(l, false)}>{l.status === 'confirmed' ? 'Unlink' : 'Not a match'}</button>
      </div>
    </li>
  );
  if (!data) return <section>{error ? <><p className="error" role="alert">{error}</p><button onClick={() => { setError(''); void load().catch((e) => setError(e.message)); }}>Retry</button></> : <p className="muted">Loading matches…</p>}</section>;
  return (
    <section>
      <div className="card-head">
        <div><h2>To check ({data.candidates.length}) <Info>Money moved between your accounts counts as neither income nor spending, a payment for a purchase you recorded as invested, and a PayPal payment your bank lists too as the booking at your bank.</Info></h2><p>Link two bookings that are one event, so it counts once.</p></div>
        {clear.length > 1 && <button className="primary nowrap" disabled={busy} onClick={() => void linkAll()}>{busy ? 'Linking…' : `Link all ${clear.length} same payments`}</button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {data.candidates.length ? <ul className="list">{data.candidates.map(card)}</ul> : <p className="muted">Nothing to check. Purchases are matched when paid in full, in the same currency, within seven days.</p>}
      {data.confirmed.length > 0 && <>
        <button className="link" onClick={() => setShowLinked(!showLinked)}>{showLinked ? 'Hide' : 'Show'} {data.confirmed.length} linked</button>
        {showLinked && <ul className="list">{data.confirmed.map(card)}</ul>}
      </>}
    </section>
  );
}

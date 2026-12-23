import {useEffect,useState} from 'react';
import type {ledgerAudit} from '../src/core/audit.ts';
import {formatMoney} from '../src/core/money.ts';
import {api} from './api.ts';
import { shortDate } from './dates.ts';
export function LedgerAudit() {
 const [audit,setAudit]=useState<ReturnType<typeof ledgerAudit>|null>(null),[error,setError]=useState('');
 useEffect(()=>{void api<ReturnType<typeof ledgerAudit>>('/api/audit').then(setAudit).catch(e=>setError(e.message));},[]);
 if(error)return <p role="alert" className="error">{error}</p>;
 if(!audit)return <p>Checking records…</p>;
 const uncertain=audit.repeated.filter(g=>!g.distinctBankReferences);
 return <section><div className="card-head"><div><h2>Record checks</h2><p>{audit.transactions} transactions · {audit.sourceRecords} saved bank observations. These checks only read; they change nothing.</p></div></div>
  <p>{audit.invalidTransfers?`${audit.invalidTransfers} transfer legs have inconsistent links.`:'Transfer links are structurally consistent.'} {audit.foreignKeyErrors?`${audit.foreignKeyErrors} broken record references.`:''}</p>
  {!!audit.identityPairs.length&&<p className="neg">Possible repeated accounts: {audit.identityPairs.map(p=>p.map(a=>a.name).join(' / ')).join('; ')}. Confirm their identity before merging records.</p>}
  <details><summary>Repeated bookings ({audit.repeated.length} groups)</summary><p>{audit.repeated.length-uncertain.length} groups have distinct bank references and are kept as separate bookings. {uncertain.length} need more evidence; equal amounts alone do not prove a duplicate.</p>
   <ul className="plain">{uncertain.map(g=><li key={g.ids.join(',')}>{shortDate(g.date)} · {g.counterparty||'No counterparty'} · {formatMoney(g.amount,g.currency)} · records {g.ids.join(', ')}</li>)}</ul>
  </details>
  <p className="muted small">{audit.legacyTransfers} older automatic transfer links remain available to inspect and unlink under Internal movements. Structural checks do not establish that they are the same economic event.</p>
 </section>;
}

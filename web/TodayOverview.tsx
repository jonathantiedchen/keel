import {useEffect,useState} from 'react';
import type {todaySummary} from '../src/core/audit.ts';
import {formatMoney} from '../src/core/money.ts';
import {api} from './api.ts';
type Destination='Goals'|'Review'|'Accounts'|'Transactions';
type Today=ReturnType<typeof todaySummary>;
export function TodayOverview({onNavigate}:{onNavigate:(page:Destination)=>void}) {
 const [data,setData]=useState<Today|null>(null),[error,setError]=useState('');
 useEffect(()=>{let active=true;void api<Today>('/api/today').then(d=>{if(active)setData(d);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[]);
 if(error)return <p className="error" role="alert">{error}</p>;
 if(!data)return <p>Loading your money…</p>;
 return <>
  <section className="today-card"><div className="card-head"><div><h2>Your cash today</h2><p>Latest bank balances, with your goals set aside.</p></div><button onClick={()=>onNavigate('Accounts')}>Update balances</button></div>
   {!data.currencies.length?<p>Connect a bank or add an account to get started.</p>:<div className="cash-grid">{data.currencies.map(c=><div key={c.currency} className="cash-tile">
    <span className="muted">{c.currency} · bank accounts</span><h3>Unreserved cash</h3><b className={`cash-value ${c.unreserved!==null&&c.unreserved<0?'neg':''}`}>{c.unreserved===null?'Balance incomplete':formatMoney(c.unreserved,c.currency)}</b>
    <p>{formatMoney(c.reserved,c.currency)} reserved for goals</p><p className="muted small">{c.balance===null?'Sync missing balances to calculate this total.':`${formatMoney(c.balance,c.currency)} total bank cash`}</p>
   </div>)}</div>}
   <p className="muted small">Unreserved cash is the bank balance minus goal allocations. Upcoming bills and pending payments may still reduce what you can spend.</p>
   <details><summary>Balance details</summary><ul className="plain">{data.accounts.map(a=><li key={a.id}>{a.name}: {a.balance===null?'unavailable':formatMoney(a.balance,a.currency)} · {a.fetchedAt?`fetched ${new Date(a.fetchedAt).toLocaleString()}`:'fetch date unknown'}{a.balanceAt?` · bank date ${a.balanceAt}`:' · bank date not supplied'}{a.error?' · last update failed':''}</li>)}</ul></details>
  </section>
  <div className="grid halves">
   <section><div className="card-head"><h2>Your goals</h2><button onClick={()=>onNavigate('Goals')}>Manage goals</button></div>
    {!data.goals.length?<p>Set aside money for your emergency fund or another goal.</p>:data.goals.map(g=><div className="goal-summary" key={g.id}><h3>{g.name} <span className="muted">{Math.round(g.reserved/g.target*100)}%</span></h3><progress value={Math.min(g.reserved,g.target)} max={g.target} aria-label={`${g.name} progress`}/><p>{formatMoney(g.reserved,g.currency)} of {formatMoney(g.target,g.currency)}</p><p className="muted small">{g.wholeAccount?'Balance of':'Confirmed'} {g.confirmedOn}</p></div>)}
   </section>
   <section><h2>Next actions</h2><ul className="action-list">
    {!!data.overReserved.length&&<li><p>Reservations exceed the balance on {data.overReserved.join(', ')}.</p><button onClick={()=>onNavigate('Goals')}>Adjust goals</button></li>}
    {(!!data.staleAccounts.length||!!data.connectionIssues)&&<li><p>Refresh {data.staleAccounts.length||'your'} bank account{data.staleAccounts.length===1?'':'s'} to check current balances.</p><button onClick={()=>onNavigate('Accounts')}>Open accounts</button></li>}
    {!!data.staleGoals.length&&<li><p>Confirm the balances of {data.staleGoals.join(', ')}.</p><button onClick={()=>onNavigate('Goals')}>Check goals</button></li>}
    <li><p>Check transfers, purchases and repeated bookings.</p><button onClick={()=>onNavigate('Review')}>Review records</button></li>
    {!!data.uncategorised&&<li><p>{data.uncategorised} bank bookings need a category.</p><button onClick={()=>onNavigate('Transactions')}>Categorise</button></li>}
   </ul></section>
  </div>
 </>;
}

import { Ring } from './ui.tsx';
import {useCallback,useEffect,useState,type FormEvent} from 'react';
import type {Goal,CashAccount} from '../src/core/goals.ts';
import {formatMoney,parseAmount,toDecimal} from '../src/core/money.ts';
import {api} from './api.ts';
import { LOCALE, shortDate } from './dates.ts';
type Data={goals:Goal[];accounts:CashAccount[];pace:Record<number,{perMonth:number;reachBy:string|null}>};
type History={id:number;target:number;reserved:number;confirmedOn:string;action:string;recordedAt:string}[];
const today=()=>new Date().toLocaleDateString('en-CA');

// Guesses only what the form starts with, by the names banks give savings accounts in English, German and the Nordic languages.
const isSavings=(name:string)=>/saving|spar|tagesgeld|festgeld|money market/i.test(name);

function GoalForm({goal,goals,accounts,onSave,onCancel}:{goal?:Goal;goals:Goal[];accounts:CashAccount[];onSave:()=>Promise<void>;onCancel:()=>void}) {
 const others=(id:number)=>goals.filter(g=>g.accountId===id&&!g.archived&&g.id!==goal?.id);
 const [accountId,setAccountId]=useState(goal?.accountId??(accounts.find(a=>isSavings(a.name)&&!others(a.id).length)??accounts[0])?.id??0);
 const [picked,setPicked]=useState<boolean|null>(goal?!!goal.wholeAccount:null); // null: not chosen yet
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const account=accounts.find(a=>a.id===accountId);
 const shared=others(accountId).length>0,owner=others(accountId).find(g=>g.wholeAccount),canFollow=!shared&&account?.balance!=null;
 const whole=canFollow&&(picked??isSavings(account.name));
 const save=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();setError('');if(!account)return;
  const f=new FormData(e.currentTarget),amount=(name:string)=>{
   const s=String(f.get(name)).trim();if(!/^\d+(?:[.,]\d+)?$/.test(s))throw new Error('Enter amounts without thousands separators, for example 50000 or 50000,50.');
   return parseAmount(s,s.includes(',')?',':'.',account.currency);
  };
  setBusy(true);
  try{await api(goal?`/api/goals/${goal.id}`:'/api/goals',{method:goal?'PUT':'POST',body:{accountId,name:f.get('name'),target:amount('target'),...(whole?{wholeAccount:true,reserved:0,confirmedOn:new Date().toISOString().slice(0,10)}:{wholeAccount:false,reserved:amount('reserved'),confirmedOn:f.get('confirmedOn')}),note:f.get('note')}});await onSave();}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 return <form className="goal-form" onSubmit={e=>void save(e)}>
  <h3>{goal?'Edit goal':'New goal'}</h3>
  {error&&<p className="error" role="alert">{error}</p>}
  <fieldset disabled={busy}>
   <label>Goal name<input name="name" defaultValue={goal?.name??'Emergency fund'} required maxLength={100}/></label>
   <label>Account<select value={accountId} onChange={e=>setAccountId(Number(e.target.value))} disabled={!!goal}>{accounts.map(a=><option key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}</select></label>
   <label>Where is the money?<select value={whole?'whole':'part'} onChange={e=>setPicked(e.target.value==='whole')}>
    <option value="whole" disabled={!canFollow}>The whole account</option><option value="part">Part of the account</option></select></label>
   <label>Target ({account?.currency})<input name="target" inputMode="decimal" defaultValue={goal?toDecimal(goal.target,goal.currency):''} required placeholder="50000"/></label>
   {!whole&&<><label>Set aside now ({account?.currency})<input name="reserved" inputMode="decimal" defaultValue={goal?toDecimal(goal.reserved,goal.currency):'0'} required/></label>
   <label>As of<input name="confirmedOn" type="date" defaultValue={today()} max={today()} required/></label></>}
   <label>Note<input name="note" defaultValue={goal?.note??''} maxLength={500}/></label>
  </fieldset>
  <p className="muted small">{whole?'The goal follows this account: whenever the balance updates, so does the goal.'
   :'For a savings pot inside your account, or money you set aside in your head. Most banks do not share these amounts, so update yours when it changes. No money moves.'}
   {!whole&&shared&&(owner?` The goal "${owner.name}" already uses this whole account: choose another one.`:' This account already holds another goal, so a goal can only use part of it.')}{!whole&&!shared&&account?.balance==null&&' To follow the whole account, sync its balance first.'}</p>
  <div className="row"><button className="primary" disabled={busy||!account}>{busy?'Saving…':'Save goal'}</button><button type="button" disabled={busy} onClick={onCancel}>Cancel</button></div>
 </form>;
}
function GoalHistory({goal}:{goal:Goal}) {
 const [rows,setRows]=useState<History|null>(null),[error,setError]=useState('');
 return <details onToggle={e=>{if(e.currentTarget.open&&!rows)void api<History>(`/api/goals/${goal.id}/history`).then(setRows).catch(e=>setError(e.message));}}>
  <summary className="muted small">History</summary>{error&&<p role="alert">{error}</p>}
  {rows?<ul className="plain">{rows.map(r=><li key={r.id}>{shortDate(r.confirmedOn)} · {formatMoney(r.reserved,goal.currency)} reserved · {r.action}</li>)}</ul>:<p>Loading…</p>}
 </details>;
}
export function Goals() {
 const [data,setData]=useState<Data|null>(null),[editing,setEditing]=useState<Goal|'new'|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const load=useCallback(async()=>setData(await api<Data>('/api/goals')),[]);
 useEffect(()=>{void load().catch(e=>setError(e.message));},[load]);
 const archive=async(g:Goal)=>{setBusy(true);setError('');try{await api(`/api/goals/${g.id}/archive`,{method:'POST'});await load();setNotice('Goal archived and its cash released. You can reopen it below.');}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 const active=data?.goals.filter(g=>!g.archived)??[];
 const totals=[...new Set(active.length?active.map(g=>g.currency):data?.accounts.slice(0,1).map(a=>a.currency))].map(cur=>{
  const own=active.filter(g=>g.currency===cur);return {cur,reserved:own.reduce((n,g)=>n+g.reserved,0),target:own.reduce((n,g)=>n+g.target,0)};});
 const fmt=(v:number,c:string)=>formatMoney(v,c);
 return <>
  {error&&<p className="error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {!data?(error?<section><button onClick={()=>{setError('');void load().catch(e=>setError(e.message));}}>Retry loading goals</button></section>:null):!data.accounts.length?<section><p className="muted">Add or connect a bank account first: goals set aside money that is already in one.</p></section>:<>
   <div className="hero hero-split">
    <div>
     <span className="hero-label">Set aside for goals</span>
     <b className="hero-value">{totals.map(t=>fmt(t.reserved,t.cur)).join(' + ')}</b>
     <div className="chips">{totals.filter(t=>t.target>0).map(t=><span key={t.cur} className="chip up">{Math.round(t.reserved/t.target*100)} % of {fmt(t.target,t.cur)}</span>)}<span className="chip" title="Goals reserve money that is already in your bank account">part of your cash, not extra</span></div>
    </div>
    <div className="hero-stats">{data.accounts.map(a=><div key={a.id}><span>{a.name}</span><b className={a.unreserved!==null&&a.unreserved<0?'neg':''}>{a.unreserved===null?'–':fmt(a.unreserved,a.currency)}</b><small>{a.unreserved===null?'sync to calculate':`free · ${fmt(a.reserved,a.currency)} reserved`}</small></div>)}</div>
   </div>
   {data.accounts.some(a=>a.unreserved!==null&&a.unreserved<0)&&<p className="error">An account's balance is below what your goals reserve. Update what each goal has set aside.</p>}
   <section>
    <div className="card-head"><div><h2>Goals</h2><p>A goal can be a whole account, such as a savings account, or part of one. Saving a goal moves no money.</p></div><button className="primary" disabled={busy} onClick={()=>setEditing('new')}>Add goal</button></div>
    {editing&&<GoalForm key={editing==='new'?'new':editing.id} goal={editing==='new'?undefined:editing} goals={data.goals} accounts={data.accounts} onCancel={()=>setEditing(null)} onSave={async()=>{await load();setEditing(null);setNotice('Goal saved. Cash and net worth are unchanged.');}}/>}
    {!active.length&&!editing&&<p className="muted">No goals yet. Add an emergency fund or another reason to set money aside.</p>}
    <div className="goal-grid">{active.map((g,i)=><article className="goal-card" key={g.id}>
     <div className="goal-top"><Ring share={g.target>0?g.reserved/g.target:0} size={64} color={`var(--series-${(i%5)+1})`} label={g.name}/><div><h3>{g.name}</h3><p className="muted small">{g.wholeAccount?`${g.accountName}, whole account`:`Part of ${g.accountName}`}</p></div></div>
     <p className="goal-amount num">{fmt(g.reserved,g.currency)} <span className="muted">/ {fmt(g.target,g.currency)}</span></p>
     <p className="muted small">{g.reserved>=g.target?'Reached':`${fmt(Math.max(0,g.target-g.reserved),g.currency)} to go`} · {g.wholeAccount?'balance of':'confirmed'} {shortDate(g.confirmedOn)}</p>
     {g.reserved<g.target&&<p className="muted small">{(p=>!p?(g.wholeAccount?'Needs a month of bookings to show when you get there.':'Confirm the balance again next month to see when you get there.'):p.reachBy?`+${fmt(p.perMonth,g.currency)} a month so far: there around ${new Date(`${p.reachBy}-15`).toLocaleDateString(LOCALE,{month:'long',year:'numeric'})}.`:g.wholeAccount?'Not growing over the last six months.':'Not growing since your first confirmation.')(data.pace[g.id])}</p>}
     {g.note&&<p className="muted small">{g.note}</p>}
     <div className="goal-actions"><button disabled={busy} onClick={()=>setEditing(g)}>{g.wholeAccount?'Edit':'Update balance'}</button><button className="link" disabled={busy} onClick={()=>void archive(g)}>Archive</button>{!g.wholeAccount&&<GoalHistory goal={g}/>}</div>
    </article>)}</div>
    {data.goals.some(g=>g.archived)&&<details className="archived"><summary className="muted small">Archived goals</summary>{data.goals.filter(g=>g.archived).map(g=><p key={g.id}>{g.name} <button className="link" disabled={busy} onClick={()=>setEditing(g)}>Reopen</button></p>)}</details>}
   </section>
  </>}
 </>;
}

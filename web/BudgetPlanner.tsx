import { useEffect, useRef, useState } from 'react';
import type { Budget } from '../src/core/budget.ts';
import { actualFlow, type FlowItem } from './budgetFlow.ts';
import type { reviewBudget } from '../src/core/budget.ts';
import type { Account, Category } from '../src/core/ledger.ts';
import { formatMoney, parseAmount, toDecimal } from '../src/core/money.ts';
import { api, useDataVersion } from './api.ts';
import { Done } from './feedback.tsx';
import { shortDate } from './dates.ts';
import { useWidth } from './charts.tsx';

type Review = ReturnType<typeof reviewBudget>;
const colors=['var(--series-1)','var(--series-2)','var(--series-3)','var(--series-4)','var(--series-5)','var(--series-gold)'];
const previousMonth=()=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;};
/** Income on the left, groups in the middle, lines on the right. A group with one line of the same name goes straight across. */
function Sankey({items,currency,income,label,restLabel}:{items:FlowItem[];currency:string;income:number;label:string;restLabel:string}) {
  const positive=items.filter(i=>i.amount>0), rest=income-positive.reduce((s,i)=>s+i.amount,0);
  const groups=[...new Set(positive.map(i=>i.group))], rows=groups.flatMap(g=>positive.filter(i=>i.group===g));
  if(rows.length && rest>0){groups.push(restLabel);rows.push({id:'rest',name:restLabel,group:restLabel,amount:rest});}
  // Narrow windows get the same picture drawn to their width, with each label on up to three short lines.
  const [ref,width]=useWidth<HTMLDivElement>(900), narrow=width<760, W=narrow?width:900, gx=narrow?Math.round(W*.28):300, lx=narrow?Math.round(W*.52):600;
  const isDirect=(g:string)=>{const own=rows.filter(i=>i.group===g);return own.length===1&&own[0]!.name===g;};
  const heads=new Set(groups.filter(g=>!isDirect(g)).map(g=>rows.find(i=>i.group===g)!.id)); // the first line of a group also carries its name
  const gap=narrow?32:18, gaps=Math.max(0,rows.length-1)*gap+(narrow?heads.size*18:0), H=narrow?320+gaps:Math.max(420,rows.length*40);
  const total=rows.reduce((s,i)=>s+i.amount,0), scale=(H-40-gaps)/Math.max(total,1);
  let y=20, source=20;
  const nodes=rows.map(i=>{if(narrow&&heads.has(i.id))y+=18;const h=i.amount*scale; const n={...i,y,h};y+=h+gap;return n;});
  const short=(s:string)=>{const max=Math.floor((W-lx-20)/6.6);return s.length>max?`${s.slice(0,max-1)}…`:s;};
  const fmt=(n:number)=>formatMoney(n,currency);
  const ribbon=(x:number,sy:number,tx:number,ty:number,h:number)=>`M${x},${sy} C${(x+tx)/2},${sy} ${(x+tx)/2},${ty} ${tx},${ty} L${tx},${ty+h} C${(x+tx)/2},${ty+h} ${(x+tx)/2},${sy+h} ${x},${sy+h} Z`;
  return <div className="budget-sankey" ref={ref}><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${fmt(income)}. ${rows.map(r=>`${r.name} ${fmt(r.amount)}`).join(', ')}`}>
    <rect x="10" y="20" width="12" height={total*scale} fill="var(--text-3)"/><text x="10" y="12">{label} · {fmt(income)}</text>
    {groups.map((group,idx)=>{
      const ns=nodes.filter(i=>i.group===group), h=ns.reduce((s,n)=>s+n.h,0), gy=ns[0]!.y, sy=source;source+=h;
      const color=group===restLabel?'var(--pos)':group==='Uncategorised'?'var(--text-3)':colors[idx%colors.length], direct=isDirect(group);
      let from=gy;
      return <g key={group}>
        <path d={ribbon(22,sy,gx,gy,h)} fill={color} opacity=".27"/>
        {!direct&&<><rect x={gx} y={gy} width="12" height={h} fill={color}/>
          {!narrow&&<text x={h<18?gx:gx+20} y={h<18?gy-7:gy+h/2} dominantBaseline={h<18?'auto':'middle'}>{group}</text>}</>}
        {ns.map(n=>{const at=from;from+=n.h;return <g key={n.id}><path d={ribbon(direct?gx:gx+12,at,lx,n.y,n.h)} fill={color} opacity=".27"/><rect x={lx} y={n.y} width="12" height={n.h} fill={color}/>{narrow
          ?<>{heads.has(n.id)&&<text className="quiet" x={lx+20} y={n.y+n.h/2-19}>{short(group)}</text>}<text x={lx+20} y={n.y+n.h/2-3}>{short(n.name)}</text><text className="quiet" x={lx+20} y={n.y+n.h/2+12}>{fmt(n.amount)}</text></>
          :<text x="622" y={n.y+n.h/2} dominantBaseline="middle">{n.name} · {fmt(n.amount)}</text>}<title>{n.name}: {fmt(n.amount)}</title></g>;})}
      </g>;})}
    </svg>{!rows.length && <p className="muted">No allocations to display.</p>}</div>;
}
export function BudgetPlanner({categories,accounts,onClassify}:{categories:Category[];accounts:Account[];onClassify:()=>void}) {
  const [month,setMonth]=useState(previousMonth),[data,setData]=useState<Review|null>(null),[plan,setPlan]=useState<Budget|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[view,setView]=useState<'plan'|'actual'>('plan'),[tab,setTab]=useState<'flow'|'review'|'plan'>('flow');
  // The plan your edits started from: Keely or another window may save a different one meanwhile.
  const base=useRef('');
  useEffect(()=>{let active=true;setData(null);setNote(null);setPlan(null);setError('');setDirty(false);api<Review>(`/api/budget/${month}/review`).then(r=>{if(active){setData(r);setPlan(r.plan);base.current=JSON.stringify(r.plan);}}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[month]);
  // Something changed elsewhere (a category, a sync): refresh the actuals, and the plan too unless you are editing it.
  const version=useDataVersion(), draft=useRef<Budget|null>(null); draft.current=dirty?plan:null;
  useEffect(()=>{if(!version)return;let active=true;const d=draft.current;
    (d?api<Review>(`/api/budget/${month}/review`,{body:d,readOnly:true}):api<Review>(`/api/budget/${month}/review`)).then(r=>{if(!active)return;setData(r);if(!d){setPlan(r.plan);base.current=JSON.stringify(r.plan);}}).catch(()=>{});return()=>{active=false;};},[version]);
  const change=(next:Budget)=>{setPlan(next);setDirty(true);};
  // While you edit, the actuals follow the unsaved plan, so a connected line shows its spending before you save.
  useEffect(()=>{if(!dirty||!plan)return;let active=true;const t=setTimeout(()=>api<Review>(`/api/budget/${month}/review`,{body:plan,readOnly:true}).then(r=>{if(active)setData(r);}).catch(()=>{}),300);return()=>{active=false;clearTimeout(t);};},[plan,dirty]);
  const [linking,setLinking]=useState(false),[note,setNote]=useState<{text:string;lines:string[];before?:Budget;after?:Budget}|null>(null);
  const autoConnect=async()=>{if(!plan)return;setLinking(true);setError('');setNote(null);try{
    const r=await api<{links:{id:string;categoryId:number|null;pattern:string;reason:string}[];usedAi:boolean;aiError:string|null}>(`/api/budget/${month}/links`,{body:plan,readOnly:true});
    const after=r.links.length?{...plan,items:plan.items.map(i=>{const l=r.links.find(x=>x.id===i.id);return l?{...i,categoryId:l.categoryId,pattern:l.pattern}:i;})}:undefined;
    if(after)change(after);
    setNote({text:`${after?`Connected ${r.links.length} line${r.links.length===1?'':'s'}. Check the plan, then save.`:'No line could be connected with confidence.'}${r.aiError?` The AI step was skipped: ${r.aiError}`:r.usedAi?'':' Set up AI in Settings to place lines whose name is not a category.'}`,
      lines:r.links.map(l=>`${plan.items.find(i=>i.id===l.id)!.name}: ${l.reason}`),before:plan,after});
  }catch(e){setError((e as Error).message);}finally{setLinking(false);}};
  const connectCategory=(name:string,target:string)=>{if(!plan||!data)return;const c=categories.find(x=>x.name===name);if(!c)return;const spent=data.unmatchedByCategory.find(x=>x.name===name)?.amount??0;
    change({...plan,items:target==='new'?[...plan.items,{id:crypto.randomUUID(),name:c.name,group:'Discretionary',amount:Math.round(spent/100)*100,categoryId:c.id,accountId:null,pattern:'',transfer:false,note:''}]:plan.items.map(i=>i.id===target?{...i,categoryId:c.id}:i)});};
  const patch=(id:string,values:Partial<Budget['items'][number]>)=>{if(plan)change({...plan,items:plan.items.map(i=>i.id===id?{...i,...values}:i)});};
  const save=async()=>{if(!plan)return;setBusy(true);setError('');try{
    const now=await api<{plan:Budget}>(`/api/budget/${month}`);
    if(JSON.stringify(now.plan)!==base.current&&!window.confirm('This budget was changed elsewhere, for example by Keely, after you started editing. Save your version and lose that change?'))return;
    await api(`/api/budget/${month}`,{method:'PUT',body:plan});const r=await api<Review>(`/api/budget/${month}/review`);setData(r);base.current=JSON.stringify(r.plan);setDirty(false);}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
  const copy=async()=>{const d=new Date(`${month}-01T12:00:00`);d.setMonth(d.getMonth()-1);const m=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;try{const r=await api<{saved:boolean;plan:Budget}>(`/api/budget/${m}`);if(!r.saved)throw new Error('The previous month has no saved budget yet.');change(r.plan);}catch(e){setError((e as Error).message);}};
  const selectMonth=(m:string)=>{if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(m))return;if(dirty&&!window.confirm('Discard unsaved budget changes?'))return;setMonth(m);};
  if(!plan||!data)return <section>{error?<p role="alert" className="error">{error}</p>:<p>Loading budget…</p>}<label>Month <input type="month" value={month} onChange={e=>selectMonth(e.target.value)}/></label></section>;
  const fmt=(n:number)=>formatMoney(n,plan.currency), allocated=plan.items.reduce((s,i)=>s+i.amount,0), actual=data.items.reduce((s,i)=>s+i.actual,0);
  const connected=plan.items.filter(i=>i.categoryId!==null||i.pattern.trim()||i.accountId!==null).length;
  const leave=()=>{if(!dirty||window.confirm('Leave the budget and discard unsaved changes?'))onClassify();};
  return <section className="budget">
    <div className="card-head">
      <div className="segmented budget-tabs" role="tablist">{(['flow','review','plan'] as const).map(t=><button key={t} role="tab" aria-selected={tab===t} className={tab===t?'on':''} onClick={()=>setTab(t)}>{{flow:'Flow',review:'Review',plan:'Plan'}[t]}</button>)}</div>
      <div className="budget-actions"><span className="muted small">{dirty?'Unsaved changes':data.saved?'Saved':'Not saved for this month'}</span><input type="month" aria-label="Month" value={month} disabled={busy} onChange={e=>selectMonth(e.target.value)}/>{(dirty||!data.saved)&&<button className="primary" onClick={save} disabled={busy}>{busy?'Saving…':'Save'}</button>}</div></div>
    {error&&<p role="alert" className="error">{error}</p>}
    {linking&&<p role="status" className="muted small">Matching each line with your categories and merchants. With AI set up this can take a minute.</p>}
    {note&&<div className="link-note"><Done onUndo={note.after&&dirty&&plan===note.after?()=>{setPlan(note.before!);setDirty(JSON.stringify(note.before)!==base.current);setNote(null);}:undefined}>{note.text}</Done>{note.lines.length>0&&<ul>{note.lines.map(l=><li key={l}>{l}</li>)}</ul>}</div>}
    {tab==='flow'&&<>
      <div className="stats"><div className="stat"><span>Income</span><b>{fmt(view==='plan'?plan.income:data.income)}</b></div><div className="stat"><span>{view==='plan'?'Allocated':'Spent on lines'}</span><b>{fmt(view==='plan'?allocated:actual)}</b></div><div className="stat"><span>{view==='plan'?(allocated>plan.income?'Overallocated':'Unallocated'):'Unassigned'}</span><b className={view==='plan'&&allocated>plan.income?'neg':''}>{fmt(view==='plan'?Math.abs(plan.income-allocated):data.unmatched)}</b></div></div>
      <div className="segmented small"><button className={view==='plan'?'on':''} onClick={()=>setView('plan')}>Plan</button><button className={view==='actual'?'on':''} onClick={()=>setView('actual')}>Actual</button></div>
      <Sankey items={view==='plan'?plan.items:actualFlow(data)} currency={plan.currency} income={view==='plan'?plan.income:data.income} label={view==='plan'?'Planned income':'Income'} restLabel={view==='plan'?'Unallocated':'Left over'}/>
      {connected<plan.items.length&&<div className="budget-readiness"><div><b>Make the chart more meaningful</b><p>A line only counts spending once it is connected to a category, merchant or account. Keel can connect them; you check before saving.</p><span>{connected} of {plan.items.length} lines connected · {fmt(data.unmatched)} outside your plan</span></div><div className="row" style={{margin:0}}><button onClick={leave}>Categorise transactions</button><button className="primary" disabled={linking} onClick={autoConnect}>{linking?'Connecting…':'Connect lines automatically'}</button></div></div>}
    </>}
    {tab==='review'&&<>
      <p className="muted small">{shortDate(data.from)} – {shortDate(data.to)} · {connected} of {plan.items.length} lines connected · {fmt(data.unmatched)} unassigned{data.unmatched>0&&<> · <button className="link" onClick={leave}>Categorise transactions</button></>}</p>
      {(data.missingRates>0||data.ambiguous>0)&&<p className="error small">{[data.missingRates>0&&`${data.missingRates} bookings skipped: missing exchange rates.`,data.ambiguous>0&&`${data.ambiguous} bookings match several lines.`].filter(Boolean).join(' ')}</p>}
      {data.transactions===0?<p className="muted">No transactions this month yet.</p>:
      <><div className="table-wrap"><table><thead><tr><th>Line</th><th className="num">Plan</th><th className="num">Actual</th><th className="num">Difference</th></tr></thead><tbody>{data.items.map(i=><tr key={i.id}><td>{i.name}</td><td className="num">{fmt(i.amount)}</td><td className="num">{i.matches?fmt(i.actual):<span className="muted">—</span>}</td><td className={`num ${i.matches&&i.actual>i.amount?'neg':''}`}>{i.matches?fmt(i.actual-i.amount):''}</td></tr>)}</tbody></table></div>
      {data.unmatchedByCategory.length>0&&<><h3>Outside your plan</h3><p className="muted small">Spending no line counts yet. Put a category into an existing line or give it a line of its own; Save when it looks right.</p>
      <div className="table-wrap"><table><thead><tr><th>Category</th><th className="num">Spent</th><th>Put into</th></tr></thead><tbody>{data.unmatchedByCategory.map(c=><tr key={c.name}><td>{c.name}</td><td className="num">{fmt(c.amount)}</td><td>{c.name==='Uncategorised'?<button className="link" onClick={leave}>Categorise these first</button>:
        <select aria-label={`Put ${c.name} into`} value="" onChange={e=>e.target.value&&connectCategory(c.name,e.target.value)}><option value="">Choose…</option><option value="new">A new line “{c.name}”</option>{plan.items.filter(i=>i.categoryId===null&&!i.transfer).map(i=><option key={i.id} value={i.id}>{i.name}{i.pattern?` (only “${i.pattern}”)`:''}</option>)}</select>}</td></tr>)}</tbody></table></div></>}</>}
    </>}
    {tab==='plan'&&<fieldset disabled={busy} className="budget-editor">
    <div className="budget-actions"><label>Currency <select aria-label="Budget currency" value={plan.currency} onChange={e=>change({...plan,currency:e.target.value})}>{['DKK','EUR','USD','GBP','SEK','NOK','CHF'].map(c=><option key={c}>{c}</option>)}</select></label><label>Monthly net income <input key={plan.currency+month+plan.income} aria-label="Monthly net income" defaultValue={toDecimal(plan.income,plan.currency)} onBlur={e=>{try{change({...plan,income:parseAmount(e.target.value,'.',plan.currency)});setError('');}catch(err){setError((err as Error).message);}}}/></label><span className="grow"/><button disabled={linking} onClick={autoConnect}>{linking?'Connecting…':'Connect lines automatically'}</button><button onClick={copy}>Copy previous month</button><button onClick={()=>change({...plan,items:[...plan.items,{id:crypto.randomUUID(),name:'New item',group:'Discretionary',amount:0,categoryId:null,accountId:null,pattern:'',transfer:false,note:''}]})}>Add line</button></div>
    <div className="budget-sheet">
      <div className="budget-sheet-head"><span>Budget item</span><span>Group</span><span>Monthly amount</span><span>% of income</span></div>
      {plan.items.map(i=>{
        const category=categories.find(c=>c.id===i.categoryId);
        const configured=i.categoryId!==null||!!i.pattern.trim()||i.accountId!==null;
        const matching=[category?.name,i.pattern.trim()?`Text: ${i.pattern}`:null,accounts.find(a=>a.id===i.accountId)?.name].filter(Boolean).join(' · ');
        return <div className="budget-sheet-row" key={i.id}>
          <div className="budget-row-main">
            <input className="budget-name" aria-label={`Item name: ${i.name}`} value={i.name} onChange={e=>patch(i.id,{name:e.target.value})}/>
            <input className="budget-group" aria-label={`Group for ${i.name}`} list="budget-groups" value={i.group} onChange={e=>patch(i.id,{group:e.target.value})}/>
            <div className="budget-amount"><input aria-label={`Monthly amount for ${i.name}`} inputMode="decimal" key={i.id+plan.currency+i.amount} defaultValue={toDecimal(i.amount,plan.currency)} onBlur={e=>{try{patch(i.id,{amount:parseAmount(e.target.value,'.',plan.currency)});setError('');}catch(err){setError((err as Error).message);}}}/><span>{plan.currency}</span></div>
            <span className="budget-share">{plan.income>0?`${(100*i.amount/plan.income).toFixed(1)}%`:'—'}</span>
          </div>
          <details className="budget-line-details"><summary><span className={`budget-match-dot ${configured?'configured':''}`}/>{configured?matching:'Connect to transactions'}<span className="budget-detail-label">Details</span></summary>
            <div className="budget-detail-body"><div className="budget-fields">
              <label>Category <select value={i.categoryId??''} onChange={e=>patch(i.id,{categoryId:e.target.value?Number(e.target.value):null})}><option value="">Any category</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label>Merchant / text contains <input placeholder="e.g. Netflix" value={i.pattern} onChange={e=>patch(i.id,{pattern:e.target.value})}/></label>
              <label>From account <select value={i.accountId??''} onChange={e=>patch(i.id,{accountId:e.target.value?Number(e.target.value):null})}><option value="">Any account</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            </div><label className="budget-transfer"><input type="checkbox" checked={i.transfer} onChange={e=>patch(i.id,{transfer:e.target.checked})}/> Include transfers / broker bookings</label><label className="budget-note">Notes <input placeholder="Optional reminder or goal" value={i.note} onChange={e=>patch(i.id,{note:e.target.value})}/></label><button className="budget-remove" onClick={()=>change({...plan,items:plan.items.filter(x=>x.id!==i.id)})}>Remove line</button></div>
          </details>
        </div>;
      })}
      <datalist id="budget-groups">{[...new Set(plan.items.map(i=>i.group))].map(g=><option key={g} value={g}/>)}</datalist>
      <div className="budget-sheet-total"><span>Total allocated</span><b>{fmt(allocated)}</b><span>{plan.income>0?`${(100*allocated/plan.income).toFixed(1)}%`:'—'}</span></div>
    </div>
    </fieldset>}
  </section>;
}

import { decideReconciliation, reviewReconciliation } from './reconciliation.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { createAccount, importRows, listCategories, listTransactions, setCategory } from './ledger.ts';
import { starterBudget, saveBudget, getBudget, reviewBudget } from './budget.ts';

import { actualFlow } from '../../web/budgetFlow.ts';

test('month targets persist independently and starter allocations balance',()=>{
 const db=openDb({path:':memory:'});try {
 const p=starterBudget();assert.equal(p.items.reduce((s,i)=>s+i.amount,0),p.income);
 saveBudget(db,'2026-10',p);saveBudget(db,'2026-11',{...p,income:4000000});
 assert.equal(getBudget(db,'2026-10').plan.income,3000000);assert.equal(getBudget(db,'2026-11').plan.income,4000000);assert.equal(getBudget(db,'2026-09').saved,false);
 }finally{db.close();}
});
test('review counts each outgoing once and exposes ambiguous, unmatched and missing FX bookings',()=>{
 const db=openDb({path:':memory:'});try {
 const a=createAccount(db,{name:'Bank',currency:'DKK',kind:'bank'});
 importRows(db,a,[{date:'2026-10-02',amount:3000000,currency:'DKK',counterparty:'Employer',description:'Salary'},{date:'2026-10-03',amount:-17000,currency:'DKK',counterparty:'Netflix',description:''},{date:'2026-10-04',amount:-5000,currency:'DKK',counterparty:'Unknown',description:''},{date:'2026-10-04',amount:-1000,currency:'USD',counterparty:'No rate',description:''}]);
 const p=starterBudget();saveBudget(db,'2026-10',p);const r=reviewBudget(db,'2026-10');assert.equal(r.income,3000000);assert.equal(r.count,1);assert.equal(r.unmatched,5000);assert.deepEqual(r.unmatchedByCategory.reduce((n,c)=>n+c.amount,0),r.unmatched);assert.equal(r.missingRates,1);assert.equal(r.items.find(i=>i.name==='Streaming')!.actual,17000);
 saveBudget(db,'2026-10',{...p,items:[...p.items,{...p.items.find(i=>i.name==='Streaming')!,id:'duplicate'}]});const overlap=reviewBudget(db,'2026-10');assert.equal(overlap.count,0);assert.equal(overlap.ambiguous,1);assert.equal(overlap.unmatched,22000);
 }finally{db.close();}
});
test('savings transfers are opt-in and only the outgoing leg is allocated',()=>{
 const db=openDb({path:':memory:'});try {
 const bank=createAccount(db,{name:'Current',currency:'DKK',kind:'bank'}), savings=createAccount(db,{name:'Savings',currency:'DKK',kind:'bank'});
 importRows(db,bank,[{date:'2026-10-05',amount:-200000,currency:'DKK',counterparty:'Emergency',description:''}]);
 importRows(db,savings,[{date:'2026-10-05',amount:200000,currency:'DKK',counterparty:'Current',description:''}]);
 const link=reviewReconciliation(db).candidates[0]!;decideReconciliation(db,link.kind,link.transactionId,link.targetId,true);
 const p=starterBudget();const item=p.items.find(i=>i.name==='Emergency fund')!;item.pattern='Emergency';saveBudget(db,'2026-10',p);
 const r=reviewBudget(db,'2026-10');assert.equal(r.income,0);assert.equal(r.count,1);assert.equal(r.items.find(i=>i.id===item.id)!.actual,200000);
 item.transfer=false;saveBudget(db,'2026-10',p);assert.equal(reviewBudget(db,'2026-10').count,0);
 }finally{db.close();}
});

test('a booking in a transfer category is neither income nor spending outside the plan',()=>{
 const db=openDb({path:':memory:'});const a=createAccount(db,{name:'Lunar',currency:'DKK',kind:'bank'});
 importRows(db,a,[{date:'2026-10-05',amount:-500000,currency:'DKK',counterparty:'',description:'Me'},{date:'2026-10-06',amount:300000,currency:'DKK',counterparty:'',description:'Me'}]);
 const internal=listCategories(db).find(c=>c.name==='Internal transfer')!.id;
 for(const t of listTransactions(db).items) setCategory(db,t.id,internal);
 const r=reviewBudget(db,'2026-10');assert.deepEqual([r.income,r.unmatched,r.unmatchedByCategory.length],[0,0,0]);
});

test('the actual chart lists categories on their own, biggest first, and joins one named like a group',()=>{
  const flow=actualFlow({items:[{id:'a',name:'Claude',group:'Subscriptions',actual:170},{id:'b',name:'Gym',group:'Subscriptions',actual:0}],
    unmatchedByCategory:[{name:'Dining out',amount:500},{name:'Subscriptions',amount:800},{name:'Travel',amount:2}]});
  assert.deepEqual(flow.map(i=>[i.group,i.name,i.amount]),[['Subscriptions','Other subscriptions',800],['Subscriptions','Claude',170],['Dining out','Dining out',500],['Travel','Travel',2]]);
});

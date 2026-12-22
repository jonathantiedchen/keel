import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from './db.ts';
import {createAccount,importRows} from './ledger.ts';
import {saveGoal,listGoals,cashAccounts,archiveGoal,goalHistory} from './goals.ts';
import {netWorth} from './networth.ts';
import {cashFlow} from './summary.ts';
import {todaySummary,ledgerAudit} from './audit.ts';
test('goals earmark existing cash without changing spending or net worth, and keep a confirmation history',()=>{
 const db=openDb({path:':memory:'});try{
  const accountId=createAccount(db,{name:'Bank',currency:'DKK',kind:'bank'});
  db.prepare("UPDATE accounts SET balance_minor=100000,balance_currency='DKK' WHERE id=?").run(accountId);
  importRows(db,accountId,[{date:'2026-11-01',amount:100000,currency:'DKK',counterparty:'Salary',description:''}]);
  const before=cashFlow(db,'2026-11','2026-11'),worth=netWorth(db,'DKK');
  const input={accountId,name:'Emergency',target:200000,reserved:60000,confirmedOn:'2026-11-01',note:''};
  const id=saveGoal(db,input);
  assert.equal(cashAccounts(db)[0]!.unreserved,40000);assert.deepEqual(netWorth(db,'DKK'),worth);assert.deepEqual(cashFlow(db,'2026-11','2026-11'),before);
  assert.throws(()=>saveGoal(db,{...input,name:'Holiday',reserved:50000}),/more than/);
  assert.equal(listGoals(db).length,1);
  db.prepare('UPDATE accounts SET balance_minor=30000 WHERE id=?').run(accountId);
  assert.equal(todaySummary(db).overReserved.length,1);
  saveGoal(db,{...input,reserved:20000},id);
  assert.equal(cashAccounts(db)[0]!.unreserved,10000);
  archiveGoal(db,id);assert.equal(cashAccounts(db)[0]!.unreserved,30000);assert.equal(goalHistory(db,id).length,3);
  assert.equal(todaySummary(db).goals.length,0);
 }finally{db.close();}
});
test('invalid dates, unknown balances and broker accounts cannot create funded goals',()=>{
 const db=openDb({path:':memory:'});try{
  const accountId=createAccount(db,{name:'Bank',currency:'EUR',kind:'bank'}),broker=createAccount(db,{name:'Broker',currency:'EUR',kind:'broker'});
  const input={accountId,name:'Goal',target:100,reserved:50,confirmedOn:'2026-11-01',note:''};
  assert.throws(()=>saveGoal(db,input),/Sync/);
  assert.throws(()=>saveGoal(db,{...input,accountId:broker}),/bank account/);
  assert.throws(()=>saveGoal(db,{...input,reserved:0,confirmedOn:'2026-02-30'}),/valid confirmation/);
  saveGoal(db,{...input,reserved:0});assert.equal(todaySummary(db).currencies[0]!.unreserved,null);
 }finally{db.close();}
});
test('audit distinguishes repeated content with distinct stable references without deleting anything',()=>{
 const db=openDb({path:':memory:'});try{
  const accountId=createAccount(db,{name:'Bank',currency:'EUR',kind:'bank'});
  const row={date:'2026-11-01',amount:-100,currency:'EUR',counterparty:'Same',description:''};
  importRows(db,accountId,['a','b'].map(ref=>({...row,ref,source:{provider:'enablebanking',key:ref,evidence:{entry_reference:ref}}})));
  assert.equal(ledgerAudit(db).repeated[0]!.distinctBankReferences,true);
  assert.equal(ledgerAudit(db).transactions,2);
 }finally{db.close();}
});

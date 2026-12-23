import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from '../core/db.ts';
import {createAccount} from '../core/ledger.ts';
import {handleApi,HttpError} from './api.ts';

test('goals API validates allocation and exposes identical totals to the overview',async()=>{
 const db=openDb({path:':memory:'});try{
  const accountId=createAccount(db,{name:'Bank',kind:'bank',currency:'DKK'});
  db.prepare("UPDATE accounts SET balance_minor=4000000,balance_currency='DKK' WHERE id=?").run(accountId);
  const input={accountId,name:'Emergency fund',target:5000000,reserved:3000000,confirmedOn:'2026-11-01',note:''};
  const goal=await handleApi(db,'POST',new URL('http://localhost/api/goals'),async()=>JSON.stringify(input)) as {id:number};
  const today=await handleApi(db,'GET',new URL('http://localhost/api/today'),async()=>'') as {currencies:{unreserved:number}[]};
  assert.equal(today.currencies[0]!.unreserved,1000000);
  await assert.rejects(()=>handleApi(db,'PUT',new URL(`http://localhost/api/goals/${goal.id}`),async()=>JSON.stringify({...input,reserved:4500000})),e=>e instanceof HttpError&&e.status===400);
  await handleApi(db,'POST',new URL(`http://localhost/api/goals/${goal.id}/archive`),async()=>'');
  const after=await handleApi(db,'GET',new URL('http://localhost/api/today'),async()=>'') as typeof today;
  assert.equal(after.currencies[0]!.unreserved,4000000);
 }finally{db.close();}
});

test('a concurrent change cannot overwrite an in-flight operation, and errors release the guard',async()=>{
 const db=openDb({path:':memory:'});try{
  let release!:(s:string)=>void;
  const body=new Promise<string>(resolve=>{release=resolve;});
  const first=handleApi(db,'POST',new URL('http://localhost/api/goals'),()=>body);
  await assert.rejects(()=>handleApi(db,'POST',new URL('http://localhost/api/backups'),async()=>JSON.stringify({password:'test password for backup'})),e=>e instanceof HttpError&&e.status===409);
  release('{}');await assert.rejects(()=>first,e=>e instanceof HttpError&&e.status===400);
  await handleApi(db,'POST',new URL('http://localhost/api/accounts'),async()=>JSON.stringify({name:'After failure',kind:'bank',currency:'EUR'}));
 }finally{db.close();}
});

test('waiting for an AI model does not block other changes',async()=>{
 const db=openDb({path:':memory:'});try{
  for(const path of ['/api/insights','/api/budget/2026-11/links']){
   let release!:(s:string)=>void;
   const body=new Promise<string>(resolve=>{release=resolve;});
   const waiting=handleApi(db,'POST',new URL(`http://localhost${path}`),()=>body);
   await handleApi(db,'POST',new URL('http://localhost/api/accounts'),async()=>JSON.stringify({name:`During ${path}`,kind:'bank',currency:'EUR'}));
   release('{"locale":5}');await assert.rejects(()=>waiting);
  }
 }finally{db.close();}
});

test('a crypto export without ISINs imports into a broker account and is listed by its symbol',async()=>{
 const db=openDb({path:':memory:'});try{
  const accountId=createAccount(db,{name:'Kraken',kind:'broker',currency:'EUR'});
  const text='txid,ordertxid,pair,time,type,ordertype,price,cost,fee,vol\nT1,O1,XBTEUR,2026-11-01 10:00:00,buy,market,80000.0,800.00,2.08,0.01\n';
  const call=(m:string,path:string,body='')=>handleApi(db,m,new URL(`http://localhost${path}`),async()=>body);
  const preview=await call('POST',`/api/accounts/${accountId}/import/preview`,JSON.stringify({text})) as {kind:string;ready:boolean;mapping:unknown};
  assert.equal(preview.kind,'trades');
  assert.equal(preview.ready,true);
  const r=await call('POST',`/api/accounts/${accountId}/import/csv`,JSON.stringify({text,mapping:preview.mapping})) as {inserted:number};
  assert.equal(r.inserted,1);
  // The next file with these columns names the account the last one went into, whichever account is asked.
  const other=createAccount(db,{name:'Giro',kind:'bank',currency:'EUR'});
  const next=await call('POST',`/api/accounts/${other}/import/preview`,JSON.stringify({text})) as {accountId:number|null;remembered:boolean};
  assert.deepEqual([(preview as {accountId?:number|null}).accountId,next.accountId,next.remembered],[null,accountId,true]);
  assert.deepEqual(await call('GET','/api/progress'),{});
  const trades=await call('GET','/api/trades?isin=BTC') as {amount:number;shares:string}[];
  assert.deepEqual(trades.map(t=>[t.amount,t.shares]),[[-80208,'0.01']]);
 }finally{db.close();}
});

test('automatic sync runs only when switched on and due',async()=>{
 const db=openDb({path:':memory:'});try{
  const call=(m:string,path:string,body='')=>handleApi(db,m,new URL(`http://localhost${path}`),async()=>body);
  assert.deepEqual(await call('POST','/api/sync/auto'),{ran:false});
  await call('PUT','/api/sync/auto/settings',JSON.stringify({hours:6}));
  const t=Date.parse('2026-12-01T00:00:00Z');
  assert.equal((await call('POST',`/api/sync/auto?now=${t}`) as {ran:boolean}).ran,true);
  assert.equal((await call('POST',`/api/sync/auto?now=${t+5*3_600_000}`) as {ran:boolean}).ran,false);
  assert.equal((await call('POST',`/api/sync/auto?now=${t+6*3_600_000}`) as {ran:boolean}).ran,true);
  await assert.rejects(call('PUT','/api/sync/auto/settings',JSON.stringify({hours:1})),(e)=>e instanceof HttpError&&e.status===400);
 }finally{db.close();}
});

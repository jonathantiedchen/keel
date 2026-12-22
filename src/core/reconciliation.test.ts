import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { createAccount, importRows, listTransactions, setCategory, listCategories } from './ledger.ts';
import { toRow } from '../connectors/enablebanking.ts';
import { reviewReconciliation, decideReconciliation, linkPayments } from './reconciliation.ts';
import { addPhysical, deletePhysical } from './physical.ts';
import { importTrades } from './holdings.ts';
import { cashFlow } from './summary.ts';
import { ledgerAudit } from './audit.ts';
import { setExcluded } from './excluded.ts';
import { handleApi } from '../server/api.ts';

function setup() {
  const db=openDb({path:':memory:'});
  const bank=createAccount(db,{name:'Bank',currency:'EUR',kind:'bank'});
  const other=createAccount(db,{name:'Savings',currency:'EUR',kind:'bank'});
  return {db,bank,other};
}
const row=(amount:number)=>({date:'2026-11-01',amount,currency:'EUR',counterparty:'Someone',description:''});
const bankRow=(ref:string|undefined,amount:string,extra:object={})=>toRow({entry_reference:ref,transaction_id:'volatile',booking_date:'2026-11-01',status:'BOOK',transaction_amount:{amount,currency:'EUR'},credit_debit_indicator:'DBIT',...extra},'EUR')!;

test('stable bank references enrich and correct a single transaction, preserving manual categories and revisions',()=>{
 const {db,bank}=setup();try {
  importRows(db,bank,[bankRow('stable','10',{creditor_account:{iban:'DE222'}})]);
  const id=listTransactions(db).items[0]!.id;
  const category=listCategories(db).find(c=>c.kind==='expense')!.id;setCategory(db,id,category);
  const result=importRows(db,bank,[bankRow('stable','12',{remittance_information:['Corrected'],transaction_id:'different'})]);
  assert.equal(result.inserted,0);assert.equal(result.updated,1);
  assert.equal(listTransactions(db).total,1);
  assert.equal(listTransactions(db).items[0]!.amount,-1200);
  assert.equal(listTransactions(db).items[0]!.categoryId,category);
  assert.equal((db.prepare('SELECT counterparty_account AS a FROM transactions').get() as {a:string}).a,'DE222');
  assert.equal((db.prepare('SELECT count(*) AS n FROM transaction_source_revisions').get() as {n:number}).n,1);
  const evidence=JSON.parse((db.prepare('SELECT evidence FROM transaction_sources').get() as {evidence:string}).evidence);
  assert.equal(evidence.creditor_account.iban,'DE222');
 }finally{db.close();}
});

test('volatile details handles do not duplicate transactions; identical legitimate rows retain multiplicity',()=>{
 const {db,bank}=setup();try {
  importRows(db,bank,[bankRow(undefined,'10'),bankRow(undefined,'10')]);
  importRows(db,bank,[bankRow(undefined,'10',{transaction_id:'new'}),bankRow(undefined,'10',{transaction_id:'newer'})]);
  assert.equal(listTransactions(db).total,2);
 }finally{db.close();}
});

test('pre-upgrade immutable references are adopted without duplicating a corrected amount',()=>{
 const {db,bank}=setup();try {
  importRows(db,bank,[{...row(-1000),ref:'stable'}]);
  importRows(db,bank,[bankRow('stable','12')]);
  assert.equal(listTransactions(db).total,1);assert.equal(listTransactions(db).items[0]!.amount,-1200);
 }finally{db.close();}
});

test('similar transactions remain visible until confirmed; unpairing survives another import',()=>{
 const {db,bank,other}=setup();try {
  importRows(db,bank,[row(-1000)]);importRows(db,other,[row(1000)]);
  assert.ok(listTransactions(db).items.every(t=>t.transferPeerId===null));
  const l=reviewReconciliation(db).candidates[0]!;
  decideReconciliation(db,l.kind,l.transactionId,l.targetId,true);
  assert.equal(cashFlow(db,'2026-11','2026-11')[0]!.spending,0);
  decideReconciliation(db,l.kind,l.transactionId,l.targetId,false);
  importRows(db,other,[row(1000)]);
  assert.equal(reviewReconciliation(db).candidates.length,0);
  assert.equal(cashFlow(db,'2026-11','2026-11')[0]!.spending,1000);
 }finally{db.close();}
});

test('a correction invalidates a confirmed transfer instead of retaining a false match',()=>{
 const {db,bank,other}=setup();try {
  importRows(db,bank,[bankRow('a','10')]);importRows(db,other,[row(1000)]);
  const l=reviewReconciliation(db).candidates[0]!;decideReconciliation(db,l.kind,l.transactionId,l.targetId,true);
  importRows(db,bank,[bankRow('a','12')]);
  assert.ok(listTransactions(db).items.every(t=>t.transferPeerId===null));
  assert.equal(reviewReconciliation(db).confirmed.length,0);
 }finally{db.close();}
});

test('linking a physical purchase counts investment once and removes the duplicate spending; deleting it restores payment',async()=>{
 const {db,bank}=setup();try {
  importRows(db,bank,[row(-100000)]);
  const id=addPhysical(db,{name:'Coin',metal:'gold',pieces:1,weightMg:16965,purity:9167,boughtOn:'2026-11-01',cost:100000,currency:'EUR'});
  const l=reviewReconciliation(db).candidates.find(l=>l.kind==='physical')!;
  await handleApi(db,'POST',new URL('http://localhost/api/reconciliation'),async()=>JSON.stringify({...l,confirm:true}));
  const m=cashFlow(db,'2026-11','2026-11')[0]!;
  assert.equal(m.spending,0);assert.equal(m.invested,100000);
  deletePhysical(db,id);
  assert.equal(cashFlow(db,'2026-11','2026-11')[0]!.spending,100000);
  assert.equal(reviewReconciliation(db).confirmed.length,0);
 }finally{db.close();}
});

test('broker funding and investment purchase remain distinct; two payments cannot claim one purchase',()=>{
 const {db,bank,other}=setup();try {
  const broker=createAccount(db,{name:'Broker',kind:'broker',currency:'EUR'});
  importRows(db,bank,[row(-100000)]);importRows(db,broker,[row(100000)]);
  let l=reviewReconciliation(db).candidates.find(l=>l.kind==='transfer')!;decideReconciliation(db,l.kind,l.transactionId,l.targetId,true);
  assert.equal(cashFlow(db,'2026-11','2026-11')[0]!.invested,0);
  importRows(db,broker,[row(-100000)]);importRows(db,other,[row(-100000)]);
  importTrades(db,broker,[{occurredAt:'2026-11-01T10:00:00',type:'buy',isin:'TEST',name:'ETF',sharesNano:1e9,amount:-100000,fees:0,taxes:0,currency:'EUR'}]);
  const candidates=reviewReconciliation(db).candidates.filter(l=>l.kind==='trade');
  assert.ok(candidates.every(c=>c.evidence.includes('Multiple possible matches')));
  assert.ok(candidates.every(c=>c.to==='Broker · ETF'));
  l=candidates.find(l=>l.from.startsWith('Broker'))!;decideReconciliation(db,l.kind,l.transactionId,l.targetId,true);
  // Select the competing payment regardless of order.
  const competing=candidates.find(c=>c.transactionId!==l.transactionId)!;
  assert.throws(()=>decideReconciliation(db,competing.kind,competing.transactionId,competing.targetId,true),/already linked/);
  assert.equal(cashFlow(db,'2026-11','2026-11')[0]!.invested,100000);
 }finally{db.close();}
});

test('exact CSV and bank observations share records in either import order without collapsing multiplicity',()=>{
 for(const bankFirst of [true,false]) {
  const {db,bank}=setup();try {
   const csv=[{...row(-1000),counterparty:''},{...row(-1000),counterparty:''}];
   const synced=[bankRow('a','10'),bankRow('b','10')];
   importRows(db,bank,bankFirst?synced:csv);
   importRows(db,bank,bankFirst?csv:synced);
   assert.equal(listTransactions(db).total,2);
   importRows(db,bank,csv);importRows(db,bank,synced);
   assert.equal(listTransactions(db).total,2);
  }finally{db.close();}
 }
});

test('corrected purchase facts invalidate a confirmation and restore the payment',()=>{
 for (const kind of ['physical','trade'] as const) {
  const {db,bank}=setup();try {
   importRows(db,bank,[row(-100000)]);
   if(kind==='physical') addPhysical(db,{name:'Coin',metal:'gold',pieces:1,weightMg:16965,purity:9167,boughtOn:'2026-11-01',cost:100000,currency:'EUR'});
   else importTrades(db,bank,[{occurredAt:'2026-11-01T10:00:00',type:'buy',isin:'TEST',name:'ETF',sharesNano:1e9,amount:-100000,fees:0,taxes:0,currency:'EUR'}]);
   const l=reviewReconciliation(db).candidates.find(l=>l.kind===kind)!;
   decideReconciliation(db,l.kind,l.transactionId,l.targetId,true);
   if(kind==='physical') db.prepare('UPDATE physical_assets SET cost_minor=110000 WHERE id=?').run(l.targetId);
   else db.prepare('UPDATE trades SET amount_minor=-110000 WHERE id=?').run(l.targetId);
   assert.equal(reviewReconciliation(db).confirmed.length,0);
   assert.equal(cashFlow(db,'2026-11','2026-11')[0]!.spending,100000);
   assert.ok(db.prepare("SELECT 1 FROM reconciliation_history WHERE action='purchase corrected'").get());
  }finally{db.close();}
 }
});

test('a payment through PayPal booked by PayPal and the bank counts once, at the bank, and can be unlinked', () => {
  const db = openDb({ path: ':memory:' });
  try {
    const bank = createAccount(db, { name: 'Lunar', currency: 'DKK', kind: 'bank' });
    const pp = createAccount(db, { name: 'PayPal', currency: 'EUR', kind: 'bank' });
    for (const d of ['2026-11-21', '2026-11-23']) db.prepare("INSERT INTO fx_rates(day,currency,per_eur) VALUES(?,'DKK',7.47)").run(d);
    const r = (date: string, amount: number, currency: string, counterparty: string) => ({ date, amount, currency, counterparty, description: '' });
    importRows(db, pp, [r('2026-11-21', -6000, 'EUR', 'Bag maker AG'), r('2026-11-21', -40000, 'DKK', 'Concertshop'), r('2026-11-21', -9999, 'EUR', 'Paid from balance')]);
    importRows(db, bank, [r('2026-11-23', -46728, 'DKK', 'PAYPAL *Bag maker AG'), r('2026-11-22', -40000, 'DKK', 'PAYPAL *CONCERTSHO'),
      r('2026-11-22', -40000, 'DKK', 'Someone else'), r('2026-11-18', -40000, 'DKK', 'PAYPAL *before'), r('2026-11-23', -80000, 'DKK', 'PAYPAL *too much')]);
    const spent = () => cashFlow(db, '2026-11', '2026-11', 'DKK')[0]!.spending;
    const before = spent();
    const { candidates } = reviewReconciliation(db);
    assert.deepEqual(candidates.map((l) => [l.kind, l.from, l.to]).sort(), [
      ['payment', 'PayPal · Bag maker AG', 'Lunar · PAYPAL *Bag maker AG'], ['payment', 'PayPal · Concertshop', 'Lunar · PAYPAL *CONCERTSHO']]);
    const l = candidates.find((x) => x.from.includes('Concertshop'))!;
    assert.throws(() => decideReconciliation(db, 'payment', l.targetId, l.transactionId, true), /Invalid/); // never the other way round
    decideReconciliation(db, 'payment', l.transactionId, l.targetId, true);
    assert.equal(Math.abs(before) - Math.abs(spent()), 40000);
    const rows = listTransactions(db, {}).items;
    assert.deepEqual([rows.find((t) => t.id === l.transactionId)!.transferPeerId, rows.find((t) => t.id === l.targetId)!.transferPeerId], [l.targetId, null]);
    assert.equal(ledgerAudit(db).invalidTransfers, 0);
    const after = reviewReconciliation(db);
    assert.deepEqual([after.candidates.length, after.confirmed.map((c) => c.kind)], [1, ['payment']]);
    decideReconciliation(db, 'payment', l.transactionId, l.targetId, true); // again: no change
    decideReconciliation(db, 'payment', l.transactionId, l.targetId, false);
    assert.equal(spent(), before);
    assert.equal(reviewReconciliation(db).candidates.length, 1); // dismissed, not suggested again
    // Leaving the bank account out makes PayPal's copy count again.
    const f = reviewReconciliation(db).candidates[0]!;
    decideReconciliation(db, 'payment', f.transactionId, f.targetId, true);
    setExcluded(db, bank, true);
    assert.equal(listTransactions(db, {}).items.find((t) => t.id === f.transactionId)!.transferPeerId, null);
  } finally { db.close(); }
});

test('linking all PayPal payments skips unclear pairs and is all or nothing', () => {
  const db = openDb({ path: ':memory:' });
  try {
    const bank = createAccount(db, { name: 'Bank', currency: 'EUR', kind: 'bank' });
    const pp = createAccount(db, { name: 'PayPal', currency: 'EUR', kind: 'bank' });
    const r = (amount: number, counterparty: string) => ({ date: '2026-11-21', amount, currency: 'EUR', counterparty, description: '' });
    importRows(db, pp, [r(-100, 'A'), r(-200, 'B'), r(-2500, 'Ann'), r(-2500, 'Bob')]);
    importRows(db, bank, [r(-100, 'PAYPAL *A'), r(-200, 'PAYPAL *B'), r(-2500, 'PAYPAL *ann'), r(-2500, 'PAYPAL *bob')]);
    const all = reviewReconciliation(db).candidates;
    const clear = all.filter((l) => !l.ambiguous);
    assert.deepEqual([all.length, clear.map((l) => l.amount).sort()], [6, [100, 200]]);
    assert.throws(() => linkPayments(db, [clear[0]!, { transactionId: clear[1]!.targetId, targetId: clear[1]!.transactionId }]), /Invalid/);
    assert.equal(reviewReconciliation(db).confirmed.length, 0);
    linkPayments(db, clear);
    assert.deepEqual([reviewReconciliation(db).confirmed.length, reviewReconciliation(db).candidates.length], [2, 4]);
  } finally { db.close(); }
});

test('money a friend sends on PayPal is no transfer from a shop purchase; top-ups and withdrawals still are', () => {
  const db = openDb({ path: ':memory:' });
  try {
    const bank = createAccount(db, { name: 'Bank', currency: 'EUR', kind: 'bank' });
    const pp = createAccount(db, { name: 'PayPal', currency: 'EUR', kind: 'bank' });
    const r = (amount: number, counterparty: string) => ({ date: '2026-11-21', amount, currency: 'EUR', counterparty, description: '' });
    importRows(db, pp, [r(7000, 'Friend'), r(12000, 'Other friend'), r(5000, 'Bank top-up'), r(-20000, ''), r(-900, 'Some shop')]);
    importRows(db, bank, [r(-7000, 'Corner shop'), r(-12000, 'PAYPAL *FURNITURE'), r(-5000, 'PAYPAL EUROPE'), r(20000, 'Me'), r(900, 'A refund')]);
    assert.deepEqual(reviewReconciliation(db).candidates.map((l) => [l.kind, l.amount]).sort(), [['transfer', 20000], ['transfer', 5000]]);
  } finally { db.close(); }
});

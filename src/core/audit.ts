import type { Db } from './db.ts';
import { cashAccounts, listGoals } from './goals.ts';
import { included, paired } from './excluded.ts';

export function ledgerAudit(db:Db) {
  const count=(sql:string)=>(db.prepare(sql).get() as {n:number}).n;
  const groups=db.prepare(`SELECT account_id AS accountId,booked_on AS date,amount_minor AS amount,currency,counterparty,
    count(*) AS count,group_concat(id) AS ids FROM transactions GROUP BY account_id,booked_on,amount_minor,currency,counterparty,description HAVING count(*)>1`).all() as {accountId:number;date:string;amount:number;currency:string;counterparty:string;count:number;ids:string}[];
  const repeated=groups.map(g=>{
    const ids=g.ids.split(',').map(Number);
    const refs=ids.map(id=>db.prepare("SELECT source_key FROM transaction_sources WHERE transaction_id=? AND provider='enablebanking' AND json_extract(evidence,'$.entry_reference')=source_key").get(id) as {source_key:string}|undefined);
    const distinctBankReferences=refs.every(Boolean) && new Set(refs.map(r=>r!.source_key)).size===ids.length;
    return {...g,ids,distinctBankReferences};
  });
  const rawAccounts=db.prepare('SELECT id,name,external_hash,bank_details FROM accounts').all() as {id:number;name:string;external_hash:string|null;bank_details:string|null}[];
  const identities=new Map<string,{id:number;name:string}[]>();
  for(const a of rawAccounts) {
    let details: {account_id?:{iban?:string}}={};
    try{details=JSON.parse(a.bank_details??'{}');}catch{/* legacy evidence */}
    const keys=[a.external_hash?`hash:${a.external_hash}`:null,details.account_id?.iban?`iban:${details.account_id.iban.replace(/\s/g,'').toUpperCase()}`:null].filter((k):k is string=>!!k);
    for(const key of keys) identities.set(key,[...(identities.get(key)??[]),{id:a.id,name:a.name}]);
  }
  const identityPairs=[...new Map([...identities.values()].filter(a=>a.length>1).map(a=>[a.map(x=>x.id).join(','),a])).values()];
  const invalidTransfers=count(`SELECT count(*) AS n FROM transactions t LEFT JOIN transactions p ON p.id=t.transfer_peer_id
    WHERE t.transfer_peer_id IS NOT NULL AND (p.id IS NULL OR p.transfer_peer_id IS NOT t.id OR t.account_id=p.account_id
    OR t.amount_minor*p.amount_minor>=0 OR (t.currency=p.currency AND t.amount_minor+p.amount_minor<>0))
    AND NOT (p.id IS NOT NULL AND t.account_id<>p.account_id AND t.amount_minor<0 AND p.amount_minor<0 AND EXISTS(SELECT 1 FROM reconciliation_decisions r
      WHERE r.kind='transfer' AND r.transaction_id=t.id AND r.target_id=p.id AND r.status='confirmed'))`); // a confirmed PayPal copy of a bank payment
  const legacyTransfers=count(`SELECT count(*) AS n FROM transactions t WHERE t.amount_minor<0 AND t.transfer_peer_id IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM reconciliation_decisions r WHERE r.kind='transfer' AND r.transaction_id=t.id AND r.target_id=t.transfer_peer_id AND r.status='confirmed')`);
  return {checkedAt:new Date().toISOString(),transactions:count('SELECT count(*) AS n FROM transactions'),sourceRecords:count('SELECT count(*) AS n FROM transaction_sources'),
    repeated,identityPairs,invalidTransfers,legacyTransfers,foreignKeyErrors:(db.pragma('foreign_key_check') as unknown[]).length};
}

export function todaySummary(db:Db) {
  const accounts=cashAccounts(db),goals=listGoals(db).filter(g=>!g.archived);
  const currencies=[...new Set(accounts.map(a=>a.currency))].map(currency=>{
    const rows=accounts.filter(a=>a.currency===currency),missing=rows.some(a=>a.balance===null);
    return {currency,balance:missing?null:rows.reduce((n,a)=>n+a.balance!,0),reserved:rows.reduce((n,a)=>n+a.reserved,0),unreserved:missing?null:rows.reduce((n,a)=>n+a.unreserved!,0)};
  });
  const now=Date.now();
  const staleAccounts=accounts.filter(a=>!a.fetchedAt || now-Date.parse(a.fetchedAt)>7*86400000 || a.error || a.balance===null).map(a=>a.name);
  const staleGoals=goals.filter(g=>!g.wholeAccount && now-Date.parse(g.confirmedOn)>30*86400000).map(g=>g.name);
  const overReserved=accounts.filter(a=>a.unreserved!==null&&a.unreserved<0).map(a=>a.name);
  const count=(sql:string)=>(db.prepare(sql).get() as {n:number}).n;
  return {accounts,currencies,goals,staleAccounts,staleGoals,overReserved,
    uncategorised:count(`SELECT count(*) AS n FROM transactions t JOIN accounts a ON a.id=t.account_id WHERE a.kind='bank' AND t.category_id IS NULL AND NOT ${paired()} AND ${included()} AND NOT EXISTS(SELECT 1 FROM reconciliation_decisions r WHERE r.transaction_id=t.id AND r.status='confirmed')`),
    connectionIssues:count("SELECT count(*) AS n FROM connections WHERE status IN ('expired','failed') OR (status='active' AND last_error IS NOT NULL)")};
}

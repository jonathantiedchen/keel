import { z } from 'zod';
import type { Db } from './db.ts';
import { EXCLUDED } from './excluded.ts';

const confirmedDate=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{
  const d=new Date(`${s}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===s && s<=new Date().toISOString().slice(0,10);
},'Use a valid confirmation date, today or earlier.');
export const goalSchema=z.object({accountId:z.number().int().positive(),name:z.string().trim().min(1).max(100),target:z.number().int().positive().max(1e13),reserved:z.number().int().min(0).max(1e13),confirmedOn:confirmedDate,wholeAccount:z.boolean().default(false),note:z.string().max(500).default('')});
export type GoalInput=z.input<typeof goalSchema>;
export interface Goal { id:number;accountId:number;accountName:string;currency:string;name:string;target:number;reserved:number;confirmedOn:string;note:string;archived:number;wholeAccount:number }
export class GoalError extends Error {}
export interface CashAccount {id:number;name:string;currency:string;balance:number|null;reserved:number;unreserved:number|null;fetchedAt:string|null;balanceAt:string|null;balanceType:string|null;error:string|null}
/** SQL: what goal `g` on account `a` sets aside. A whole-account goal follows the bank balance; without one, the last known amount stands. */
const RESERVED=`CASE WHEN g.whole_account=1 AND g.archived=0 AND a.balance_minor IS NOT NULL AND a.balance_currency=a.currency THEN max(0,a.balance_minor) ELSE g.reserved_minor END`;
export function cashAccounts(db:Db):CashAccount[] {
  return (db.prepare(`SELECT a.id,a.name,a.currency,CASE WHEN a.balance_currency=a.currency THEN a.balance_minor ELSE NULL END AS balance,
    a.balance_fetched_at AS fetchedAt,a.balance_at AS balanceAt,a.balance_type AS balanceType,a.balance_error AS error,
    coalesce((SELECT sum(${RESERVED}) FROM goals g WHERE g.account_id=a.id AND g.archived=0),0) AS reserved
    FROM accounts a WHERE a.kind='bank' AND a.id NOT IN ${EXCLUDED} ORDER BY a.name`).all() as Omit<CashAccount,'unreserved'>[]).map(a=>({...a,unreserved:a.balance===null?null:a.balance-a.reserved}));
}
export function listGoals(db:Db):Goal[] {
  return db.prepare(`SELECT g.id,g.account_id AS accountId,a.name AS accountName,a.currency,g.name,g.target_minor AS target,${RESERVED} AS reserved,
    CASE WHEN g.whole_account=1 AND g.archived=0 THEN coalesce(substr(a.balance_at,1,10),substr(a.balance_fetched_at,1,10),g.confirmed_on) ELSE g.confirmed_on END AS confirmedOn,
    g.note,g.archived,g.whole_account AS wholeAccount FROM goals g JOIN accounts a ON a.id=g.account_id ORDER BY g.archived,g.id`).all() as Goal[];
}
export function saveGoal(db:Db,input:GoalInput,id?:number):number {
  const parsed=goalSchema.parse(input);
  return db.transaction(()=>{
    const old=id?listGoals(db).find(g=>g.id===id):undefined;
    if(id && !old) throw new GoalError('No such goal.');
    if(old && old.accountId!==parsed.accountId) throw new GoalError('A goal stays with its account. Archive it before creating one on another account.');
    const account=cashAccounts(db).find(a=>a.id===parsed.accountId);
    if(!account) throw new GoalError('Choose an existing bank account.');
    const others=listGoals(db).filter(o=>o.accountId===account.id && !o.archived && o.id!==id);
    const follower=others.find(o=>o.wholeAccount);
    if(follower) throw new GoalError(`The whole account already belongs to the goal "${follower.name}".`);
    if(parsed.wholeAccount && others.length) throw new GoalError('This account already holds another goal. Archive it first, or use part of the account.');
    if(parsed.wholeAccount && account.balance===null) throw new GoalError('Sync this account first, so the goal can follow its balance.');
    const g=parsed.wholeAccount?{...parsed,reserved:Math.max(0,account.balance!),confirmedOn:new Date().toISOString().slice(0,10)}:parsed;
    const other=account.reserved-(old && !old.archived?old.reserved:0);
    // Permit corrections that reduce an existing over-allocation, never make one larger.
    const previous=old && !old.archived?old.reserved:0;
    if(g.reserved>previous && (account.balance===null || other+g.reserved>Math.max(0,account.balance))) throw new GoalError(account.balance===null?'Sync this account before reserving cash.':'This would reserve more than the account balance. Reduce another goal or sync the account first.');
    let goalId=id;
    if(goalId) db.prepare('UPDATE goals SET name=?,target_minor=?,reserved_minor=?,confirmed_on=?,note=?,whole_account=?,archived=0 WHERE id=?').run(g.name,g.target,g.reserved,g.confirmedOn,g.note,Number(g.wholeAccount),goalId);
    else goalId=Number(db.prepare('INSERT INTO goals(account_id,name,target_minor,reserved_minor,confirmed_on,note,whole_account) VALUES(?,?,?,?,?,?,?)').run(g.accountId,g.name,g.target,g.reserved,g.confirmedOn,g.note,Number(g.wholeAccount)).lastInsertRowid);
    db.prepare('INSERT INTO goal_history(goal_id,target_minor,reserved_minor,confirmed_on,action) VALUES(?,?,?,?,?)').run(goalId,g.target,g.reserved,g.confirmedOn,g.wholeAccount?'follows the account':old && !old.wholeAccount?'confirmed':'opening allocation');
    return goalId;
  })();
}
export function archiveGoal(db:Db,id:number):void {
  db.transaction(()=>{
    const old=listGoals(db).find(g=>g.id===id);
    if(!old) throw new GoalError('No such goal.');
    if(old.archived)return;
    db.prepare('UPDATE goals SET archived=1,reserved_minor=0 WHERE id=?').run(id);
    db.prepare('INSERT INTO goal_history(goal_id,target_minor,reserved_minor,confirmed_on,action) VALUES(?,?,0,?,?)').run(id,old.target,new Date().toISOString().slice(0,10),'archived; reservation released');
  })();
}
export function goalHistory(db:Db,id:number) {
  return db.prepare('SELECT id,target_minor AS target,reserved_minor AS reserved,confirmed_on AS confirmedOn,action,recorded_at AS recordedAt FROM goal_history WHERE goal_id=? ORDER BY id DESC').all(id);
}

/** The confirmed balances of a part-of-account goal, oldest first, from the last time it was opened as one. */
export function confirmations(db:Db,id:number):{reserved:number;confirmedOn:string;action:string}[] {
  const h=(goalHistory(db,id) as {reserved:number;confirmedOn:string;action:string}[]).reverse();
  return h.slice(Math.max(0,h.findLastIndex(x=>x.action==='opening allocation')));
}

/** What a whole-account goal held at the end of `day`, or of its first booking day if that is later: today's balance without the bookings since. */
export function followedSince(db:Db,g:Goal,day:string):{reserved:number;confirmedOn:string}|undefined {
  const first=(db.prepare('SELECT min(booked_on) AS day FROM transactions WHERE account_id=?').get(g.accountId) as {day:string|null}).day;
  if(!first) return undefined;
  const from=first>day?first:day;
  const {since}=db.prepare('SELECT coalesce(sum(amount_minor),0) AS since FROM transactions WHERE account_id=? AND currency=? AND booked_on>? AND booked_on<=?').get(g.accountId,g.currency,from,g.confirmedOn) as {since:number};
  return {reserved:Math.max(0,g.reserved-since),confirmedOn:from};
}

/** How fast each open goal has grown, and the month it gets there at that pace: between its first and latest confirmation,
 *  or for a whole account over up to the last six months of bookings. */
export function goalPace(db:Db,today=new Date().toISOString().slice(0,10)):Record<number,{perMonth:number;reachBy:string|null}> {
  const out:Record<number,{perMonth:number;reachBy:string|null}>={};
  for(const g of listGoals(db).filter(g=>!g.archived)){
    const h=g.wholeAccount?[]:confirmations(db,g.id).filter(x=>x.action!=='archived; reservation released').sort((a,b)=>a.confirmedOn.localeCompare(b.confirmedOn));
    const halfYearAgo=new Date(Date.parse(today)-182*86_400_000).toISOString().slice(0,10);
    const first=g.wholeAccount?followedSince(db,g,halfYearAgo):h[0],last=g.wholeAccount?g:h.at(-1);
    if(!first||!last)continue;
    const months=(Date.parse(last.confirmedOn)-Date.parse(first.confirmedOn))/86_400_000/30.44;
    if(months<0.9)continue; // under a month apart says little about a pace
    const perMonth=Math.round((last.reserved-first.reserved)/months);
    if(perMonth<=0||g.reserved>=g.target){out[g.id]={perMonth,reachBy:null};continue;}
    const d=new Date(`${today.slice(0,7)}-01T00:00:00Z`);d.setUTCMonth(d.getUTCMonth()+Math.ceil((g.target-g.reserved)/perMonth));
    out[g.id]={perMonth,reachBy:d.toISOString().slice(0,7)};
  }
  return out;
}

import { z } from 'zod';
import type { Db } from './db.ts';
import { monthBounds, monthStartDay } from './summary.ts';
import { fxConverter } from './fxrates.ts';
import { included, paired } from './excluded.ts';

export const budgetSchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/), income: z.number().int().min(0).max(1e12),
  items: z.array(z.object({ id: z.string().min(1).max(100), name: z.string().trim().min(1).max(100), group: z.string().trim().min(1).max(100), amount: z.number().int().min(0).max(1e12), categoryId: z.number().int().positive().nullable(), pattern: z.string().max(200), accountId: z.number().int().positive().nullable(), transfer: z.boolean(), note: z.string().max(500) })).max(100),
}).refine(p => new Set(p.items.map(i => i.id)).size === p.items.length, 'Line IDs must be unique');
export type Budget = z.infer<typeof budgetSchema>;
/** An example with round numbers, to be changed: shown until a month has a saved plan. */
export function starterBudget(): Budget {
  const rows: [string,string,number,string,boolean,string][] = [
    ['Rent','Home',1000,'',false,''], ['Electricity','Home',60,'',false,''], ['Insurance','Home',60,'',false,''], ['Groceries','Home',320,'',false,''],
    ['Gym','Subscriptions',30,'',false,''], ['Internet','Subscriptions',30,'',false,''], ['Phone','Subscriptions',15,'',false,''], ['Streaming','Subscriptions',15,'netflix',false,''],
    ['Discretionary','Discretionary',670,'',false,''], ['Emergency fund','Savings & Investing',300,'',true,'Aim for 3 to 6 months of what you need.'], ['Investing','Savings & Investing',350,'',true,''], ['Travel fund','Savings & Investing',150,'',true,''],
  ];
  return {currency:'EUR',income:300000,items:rows.map(([name,group,amount,pattern,transfer,note],i)=>({id:`line-${i}`,name,group,amount:amount*100,pattern,transfer,note,categoryId:null,accountId:null}))};
}
export function getBudget(db: Db, month: string) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(`budget:${month}`) as {value:string}|undefined;
  return { saved: !!row, plan: row ? budgetSchema.parse(JSON.parse(row.value)) : starterBudget() };
}
/** The plan a change to `month` builds on: its own, or the latest earlier saved one (never the example). Null: nothing saved up to then. */
export function budgetToChange(db: Db, month: string): { from: string; plan: Budget } | null {
  const row = db.prepare(`SELECT key FROM settings WHERE key LIKE 'budget:____-__' AND key <= ? ORDER BY key DESC LIMIT 1`).get(`budget:${month}`) as {key:string}|undefined;
  const from = row?.key.slice('budget:'.length);
  return from ? { from, plan: getBudget(db, from).plan } : null;
}
export function saveBudget(db: Db, month: string, plan: Budget) {
  db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(`budget:${month}`,JSON.stringify(budgetSchema.parse(plan)));
  return getBudget(db,month);
}
/** Plan against actual for a month. Pass `draft` to preview a plan that is not saved yet. */
export function reviewBudget(db: Db, month: string, draft?: Budget) {
  const stored=getBudget(db,month), plan=draft??stored.plan, saved=stored.saved;
  const [from,to]=monthBounds(month,month,monthStartDay(db));
  const fx=fxConverter(db); let income=0,unmatched=0,missingRates=0,ambiguous=0,count=0;
  const items=plan.items.map(i=>({...i,actual:0,matches:0}));
  // Spending outside every line, per category: categorising shows up in the review even before a line is connected.
  const names=new Map((db.prepare('SELECT id, name FROM categories').all() as {id:number;name:string}[]).map(c=>[c.id,c.name]));
  const byCategory=new Map<string,number>();
  const rows=db.prepare(`SELECT t.*, ${paired()} AS paired, a.kind, c.kind AS categoryKind FROM transactions t JOIN accounts a ON a.id=t.account_id LEFT JOIN categories c ON c.id=t.category_id WHERE booked_on BETWEEN ? AND ? AND ${included()} ORDER BY t.id`).all(from,to) as {categoryKind:string|null;amount_minor:number;currency:string;booked_on:string;category_id:number|null;account_id:number;counterparty:string;description:string;transfer_peer_id:number|null;paired:number;kind:string}[];
  for(const t of rows){
    const v=fx(t.amount_minor,t.currency,plan.currency,t.booked_on);
    if(v===null){missingRates++;continue;}
    const amount=Math.round(v);
    // A transfer category (Internal transfer, Securities trade) moves your own money, like a paired transfer: only lines that include transfers count it.
    const moved=!!t.paired||t.categoryKind==='transfer';
    if(amount>0){if(!moved && t.kind==='bank') income+=amount;continue;}
    if(amount===0)continue;
    const text=`${t.counterparty} ${t.description}`.toLowerCase();
    const candidates=items.filter(i => (i.categoryId!==null || !!i.pattern.trim() || i.accountId!==null) && (i.categoryId===null || i.categoryId===t.category_id) && (i.accountId===null || i.accountId===t.account_id) && (!i.pattern.trim() || text.includes(i.pattern.trim().toLowerCase())) && (i.transfer || (!moved && t.kind==='bank')));
    if(candidates.length===1){candidates[0]!.actual-=amount;candidates[0]!.matches++;count++;}
    else if(!moved && t.kind==='bank' || candidates.length>1){
      unmatched-=amount;if(candidates.length>1)ambiguous++;
      const name=(t.category_id!==null&&names.get(t.category_id))||'Uncategorised';
      byCategory.set(name,(byCategory.get(name)??0)-amount);
    }
  }
  const unmatchedByCategory=[...byCategory].map(([name,amount])=>({name,amount})).sort((a,b)=>b.amount-a.amount);
  return {plan,saved,month,from,to,income,items,unmatched,unmatchedByCategory,missingRates,ambiguous,count,transactions:rows.length};
}

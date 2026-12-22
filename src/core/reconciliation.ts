// Reviewed links between observations of one event. Source rows remain intact.
import type { Db } from './db.ts';
import { fxConverter } from './fxrates.ts';
import { EXCLUDED } from './excluded.ts';

/** 'payment': one purchase paid through PayPal and booked twice, by PayPal and by the bank or card that funded it. The bank's
 *  booking counts; PayPal's copy points at it with transfer_peer_id (one-sided), so every total already leaves the copy out.
 *  Stored as a 'transfer' decision with two outgoing sides, which needs no schema change. */
export type LinkKind = 'transfer' | 'trade' | 'physical' | 'payment';
const stored = (kind: LinkKind) => (kind === 'payment' ? 'transfer' : kind);
export interface ReconciliationLink {
  kind: LinkKind; transactionId: number; targetId: number;
  from: string; to: string; date: string; targetDate: string;
  amount: number; currency: string; targetAmount: number; targetCurrency: string;
  evidence: string; status: 'suggested' | 'confirmed';
  ambiguous?: boolean; // another suggestion shares one of its sides
}
interface Payment { id: number; account_id: number; accountName: string; booked_on: string; amount_minor: number; currency: string; counterparty: string; description: string; transfer_peer_id: number | null }
const days = (a: string, b: string) => Math.abs(Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 86_400_000;
const payment = (db: Db, id: number) => db.prepare(`SELECT t.*, a.name AS accountName FROM transactions t JOIN accounts a ON a.id=t.account_id WHERE t.id=?`).get(id) as Payment | undefined;
const linked = (db: Db, id: number) => db.prepare(`SELECT 1 FROM reconciliation_decisions WHERE status='confirmed' AND (transaction_id=? OR (kind='transfer' AND target_id=?))`).get(id,id);

const viaPayPal = (db: Db, accountId: number) => !!db.prepare(`SELECT 1 FROM accounts a LEFT JOIN connections c ON c.id=a.connection_id WHERE a.id=? AND (a.name LIKE '%paypal%' OR c.bank LIKE '%paypal%')`).get(accountId);

/** PayPal names the shop or friend on the other side. Such a booking is no transfer with your own bank, unless the bank's side names PayPal
 *  itself: "PAYPAL *SHOP" is a purchase there. */
function betweenOwnAccounts(db: Db, l: ReconciliationLink): boolean {
  const sides = [payment(db, l.transactionId)!, payment(db, l.targetId)!];
  const pp = sides.findIndex((s) => viaPayPal(db, s.account_id));
  if (pp < 0) return true;
  const bank = sides[1 - pp]!;
  return !sides[pp]!.counterparty || /paypal(?![ _]*\*)/i.test(`${bank.counterparty} ${bank.description}`);
}

function describe(db: Db, kind: LinkKind, transactionId: number, targetId: number): ReconciliationLink | null {
  const p = payment(db, transactionId);
  if (!p || p.amount_minor >= 0) return null;
  let to: string, targetDate: string, targetAmount: number, targetCurrency: string;
  if (kind === 'transfer') {
    const q = payment(db, targetId);
    if (!q || q.amount_minor <= 0 || p.account_id === q.account_id) return null;
    to = [q.accountName,q.counterparty||q.description].filter(Boolean).join(' · '); targetDate = q.booked_on; targetAmount = q.amount_minor; targetCurrency = q.currency;
  } else if (kind === 'payment') {
    const q = payment(db, targetId);
    if (!q || q.amount_minor >= 0 || p.account_id === q.account_id || !viaPayPal(db, p.account_id) || viaPayPal(db, q.account_id) || !/paypal/i.test(`${q.counterparty} ${q.description}`)) return null;
    to = [q.accountName,q.counterparty||q.description].filter(Boolean).join(' · '); targetDate = q.booked_on; targetAmount = -q.amount_minor; targetCurrency = q.currency;
  } else if (kind === 'physical') {
    const a = db.prepare('SELECT name,bought_on,cost_minor,currency FROM physical_assets WHERE id=?').get(targetId) as {name:string;bought_on:string|null;cost_minor:number;currency:string}|undefined;
    if (!a?.bought_on || a.cost_minor <= 0) return null;
    to = a.name; targetDate = a.bought_on; targetAmount = a.cost_minor; targetCurrency = a.currency;
  } else {
    const a = db.prepare("SELECT a.name AS accountName,t.name,t.occurred_at,t.amount_minor,t.currency FROM trades t JOIN accounts a ON a.id=t.account_id WHERE t.id=? AND t.type='buy'").get(targetId) as {accountName:string;name:string;occurred_at:string;amount_minor:number;currency:string}|undefined;
    if (!a || a.amount_minor >= 0) return null;
    to = `${a.accountName} · ${a.name}`; targetDate = a.occurred_at.slice(0,10); targetAmount = -a.amount_minor; targetCurrency = a.currency;
  }
  return {kind,transactionId,targetId,from:[p.accountName,p.counterparty||p.description].filter(Boolean).join(' · '),date:p.booked_on,amount:-p.amount_minor,currency:p.currency,to,targetDate,targetAmount,targetCurrency,evidence:'',status:'suggested'};
}

/** Exact full-amount purchases only in v1. Cross-currency transfers and PayPal payments require explicit review. */
function matches(db: Db, l: ReconciliationLink, fx = fxConverter(db,7)): boolean {
  if (l.kind === 'payment' && l.targetDate < l.date && days(l.date,l.targetDate) > 1) return false; // the bank books after PayPal does
  if (days(l.date,l.targetDate) > (l.kind === 'transfer' ? 3 : 7)) return false;
  if (l.currency === l.targetCurrency) return l.amount === l.targetAmount && (l.kind !== 'transfer' || betweenOwnAccounts(db, l));
  if (l.kind !== 'transfer' && l.kind !== 'payment') return false;
  const sent = fx(l.amount,l.currency,'EUR',l.date), got = fx(l.targetAmount,l.targetCurrency,'EUR',l.targetDate);
  // The bank charges PayPal's price plus its own or PayPal's conversion fee, up to about 4.5%.
  if (l.kind === 'payment') return sent !== null && got !== null && got/sent >= 0.995 && got/sent <= 1.05;
  return sent !== null && got !== null && sent/got >= 0.995 && sent/got <= 1.03 && betweenOwnAccounts(db, l);
}

/** A transfer between two of your accounts that can be linked now: money out, the same money in nearby, neither side linked yet. */
export function transferLink(db: Db, outId: number, inId: number): ReconciliationLink | null {
  const l = describe(db, 'transfer', outId, inId);
  if (!l || !matches(db, l)) return null;
  if (payment(db, outId)!.transfer_peer_id || payment(db, inId)!.transfer_peer_id || linked(db, outId) || linked(db, inId)) return null;
  if (db.prepare(`SELECT 1 FROM transactions WHERE id IN (?, ?) AND account_id IN ${EXCLUDED}`).get(outId, inId)) return null;
  return l;
}

export function reviewReconciliation(db: Db): { candidates: ReconciliationLink[]; confirmed: ReconciliationLink[] } {
  const confirmed: ReconciliationLink[] = [];
  const decisions = db.prepare("SELECT CASE WHEN kind='transfer' AND (SELECT amount_minor FROM transactions WHERE id=target_id)<0 THEN 'payment' ELSE kind END AS kind,transaction_id AS transactionId,target_id AS targetId,status FROM reconciliation_decisions").all() as {kind:LinkKind;transactionId:number;targetId:number;status:string}[];
  const key = (kind:LinkKind,t:number,target:number) => `${kind}:${t}:${target}`;
  const decided = new Set(decisions.map(d=>key(d.kind,d.transactionId,d.targetId)));
  for (const d of decisions.filter(d=>d.status==='confirmed')) {
    const l=describe(db,d.kind,d.transactionId,d.targetId);
    if(l) confirmed.push({...l,status:'confirmed',evidence:'Confirmed by you'});
  }
  // Preserve and expose pre-upgrade matches; do not silently reinterpret historical data.
  for (const p of db.prepare('SELECT id,transfer_peer_id AS peer FROM transactions WHERE amount_minor<0 AND transfer_peer_id IS NOT NULL').all() as {id:number;peer:number}[]) {
    if(decided.has(key('transfer',p.id,p.peer))) continue;
    const l=describe(db,'transfer',p.id,p.peer);
    if(l) confirmed.push({...l,status:'confirmed',evidence:'Legacy automatic match — review if incorrect'});
  }
  const candidates: ReconciliationLink[] = [];
  const fx = fxConverter(db,7); // reads every rate, so once for all pairs
  const outgoing = db.prepare(`SELECT id,booked_on AS day FROM transactions WHERE amount_minor<0 AND transfer_peer_id IS NULL AND account_id NOT IN ${EXCLUDED}
    AND NOT EXISTS (SELECT 1 FROM reconciliation_decisions r WHERE r.status='confirmed' AND (r.transaction_id=transactions.id OR (r.kind='transfer' AND r.target_id=transactions.id)))`).all() as {id:number;day:string}[];
  for(const p of outgoing) {
    const targets: {kind:LinkKind;id:number}[] = [
      ...(!viaPayPal(db,payment(db,p.id)!.account_id) ? [] : (db.prepare(`SELECT id FROM transactions WHERE amount_minor<0 AND transfer_peer_id IS NULL AND account_id NOT IN ${EXCLUDED} AND (counterparty LIKE '%paypal%' OR description LIKE '%paypal%') AND abs(julianday(booked_on)-julianday(?))<=7`).all(p.day) as {id:number}[]).filter(t=>!linked(db,t.id)).map(t=>({...t,kind:'payment' as const}))),
      ...(db.prepare(`SELECT id FROM transactions WHERE amount_minor>0 AND transfer_peer_id IS NULL AND account_id NOT IN ${EXCLUDED} AND abs(julianday(booked_on)-julianday(?))<=3`).all(p.day) as {id:number}[]).map(t=>({...t,kind:'transfer' as const})),
      ...(db.prepare(`SELECT id FROM trades WHERE type='buy' AND account_id NOT IN ${EXCLUDED} AND abs(julianday(substr(occurred_at,1,10))-julianday(?))<=7`).all(p.day) as {id:number}[]).map(t=>({...t,kind:'trade' as const})),
      ...(db.prepare('SELECT id FROM physical_assets WHERE abs(julianday(bought_on)-julianday(?))<=7').all(p.day) as {id:number}[]).map(t=>({...t,kind:'physical' as const})),
    ];
    for(const t of targets) {
      if(decided.has(key(t.kind,p.id,t.id))) continue;
      if(db.prepare("SELECT 1 FROM reconciliation_decisions WHERE kind=? AND target_id=? AND status='confirmed'").get(stored(t.kind),t.id)) continue;
      const l=describe(db,t.kind,p.id,t.id);
      if(!l || !matches(db,l,fx)) continue;
      l.evidence = l.kind==='payment' ? 'Paid through PayPal and booked by both. Linked, only the booking at your bank counts.' : l.currency===l.targetCurrency ? 'Same amount and nearby dates; confirm these are the same event.' : 'Nearby dates and approximate FX match; confirm both accounts and any fees.';
      candidates.push(l);
    }
  }
  const payments = new Map<number,number>(), targets = new Map<string,number>();
  for (const l of candidates) {
    payments.set(l.transactionId,(payments.get(l.transactionId)??0)+1);
    const target=`${l.kind}:${l.targetId}`;
    targets.set(target,(targets.get(target)??0)+1);
  }
  for (const l of candidates) {
    if (payments.get(l.transactionId)!>1 || targets.get(`${l.kind}:${l.targetId}`)!>1) {
      l.ambiguous = true;
      l.evidence = `Multiple possible matches share this payment or purchase. ${l.evidence}`;
    }
  }
  return {candidates,confirmed};
}

export function decideReconciliation(db: Db, kind: LinkKind, transactionId: number, targetId: number, confirm: boolean): void {
  db.transaction(()=>{
    const l=describe(db,kind,transactionId,targetId);
    if(!l) throw new Error('Invalid reconciliation link');
    if(confirm) {
      if(!matches(db,l)) throw new Error('The amounts or dates no longer match. Refresh the review.');
      const existing = db.prepare("SELECT 1 FROM reconciliation_decisions WHERE kind=? AND transaction_id=? AND target_id=? AND status='confirmed'").get(stored(kind),transactionId,targetId);
      if(existing) return;
      const p=payment(db,transactionId)!;
      if(p.transfer_peer_id || linked(db,transactionId) || (stored(kind)==='transfer' && (payment(db,targetId)!.transfer_peer_id || linked(db,targetId)))) throw new Error('A transaction is already linked. Unlink it first.');
      if(db.prepare("SELECT 1 FROM reconciliation_decisions WHERE kind=? AND target_id=? AND status='confirmed'").get(stored(kind),targetId)) throw new Error('This purchase or transfer is already linked.');
    }
    db.prepare(`INSERT INTO reconciliation_decisions(kind,transaction_id,target_id,status) VALUES(?,?,?,?)
      ON CONFLICT(kind,transaction_id,target_id) DO UPDATE SET status=excluded.status,decided_at=datetime('now')`).run(stored(kind),transactionId,targetId,confirm?'confirmed':'rejected');
    if(stored(kind)==='transfer') {
      if(confirm) {
        db.prepare('UPDATE transactions SET transfer_peer_id=? WHERE id=?').run(targetId,transactionId);
        if(kind==='transfer') db.prepare('UPDATE transactions SET transfer_peer_id=? WHERE id=?').run(transactionId,targetId);
      } else {
        db.prepare('UPDATE transactions SET transfer_peer_id=NULL WHERE (id=? AND transfer_peer_id=?) OR (id=? AND transfer_peer_id=?)').run(transactionId,targetId,targetId,transactionId);
      }
    }
    db.prepare('INSERT INTO reconciliation_history(kind,transaction_id,target_id,action) VALUES(?,?,?,?)').run(kind,transactionId,targetId,confirm?'confirmed':'rejected');
  })();
}

/** Confirms several PayPal payments at once: all of them, or none if one no longer fits. */
export function linkPayments(db: Db, pairs: { transactionId: number; targetId: number }[]): void {
  db.transaction(() => { for (const p of pairs) decideReconciliation(db, 'payment', p.transactionId, p.targetId, true); })();
}

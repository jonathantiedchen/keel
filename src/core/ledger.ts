// The ledger: accounts, categories, rules and transactions. All writes go through here.
import type { Db } from './db.ts';
import type { BankRow } from './csv.ts';
import { minorDigits } from './money.ts';
import { EXCLUDED, included, paired, setExcluded } from './excluded.ts';

export type AccountKind = 'bank' | 'broker';
export type CategoryKind = 'income' | 'expense' | 'investment' | 'transfer';
export type RuleField = 'counterparty' | 'description' | 'any';

export interface Account { id: number; name: string; currency: string; kind: AccountKind; transactions: number; trades: number; lastBooked: string | null; bank: string | null; excluded: number }
export interface Category { id: number; name: string; kind: CategoryKind }
export interface Rule { id: number; field: RuleField; pattern: string; categoryId: number; categoryName: string }
export interface Transaction {
  id: number; accountId: number; accountName: string; bookedOn: string; amount: number; currency: string;
  counterparty: string; description: string; categoryId: number | null; categoryName: string | null;
  categorySource: 'rule' | 'manual' | null; ruleId: number | null; transferPeerId: number | null; samePayment: 0 | 1; purchaseKind: 'trade' | 'physical' | null;
  autoCategorised: 0 | 1;
}

export function listAccounts(db: Db): Account[] {
  return db.prepare(`SELECT a.id, a.name, a.currency, a.kind, count(t.id) AS transactions, (SELECT count(*) FROM trades WHERE account_id = a.id) AS trades, max(t.booked_on) AS lastBooked, c.bank, a.id IN ${EXCLUDED} AS excluded
    FROM accounts a LEFT JOIN transactions t ON t.account_id = a.id LEFT JOIN connections c ON c.id = a.connection_id
    GROUP BY a.id ORDER BY a.name`).all() as Account[];
}

export function updateAccount(db: Db, id: number, input: { name?: string; kind?: AccountKind }): void {
  if(input.kind==='broker' && db.prepare('SELECT 1 FROM goals WHERE account_id=? AND archived=0').get(id)) throw new Error('Archive this account\'s goals before changing it to a broker account.');
  const before = db.prepare('SELECT name FROM accounts WHERE id = ?').get(id) as { name: string } | undefined;
  const r = db.prepare('UPDATE accounts SET name = coalesce(?, name), kind = coalesce(?, kind) WHERE id = ?').run(input.name?.trim() ?? null, input.kind ?? null, id);
  if (r.changes === 0) throw new Error(`No account ${id}`);
  // Banks name accounts after their holder; keep old names so payments to your own name are still recognised after a rename.
  if (before && input.name && input.name.trim() !== before.name) {
    const old = JSON.parse((db.prepare(`SELECT value FROM settings WHERE key = 'former_account_names'`).get() as { value: string } | undefined)?.value ?? '[]') as string[];
    db.prepare(`INSERT INTO settings (key, value) VALUES ('former_account_names', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`).run(JSON.stringify([...new Set([...old, before.name])]));
  }
}

/** Every name your accounts have had: banks name them after you, so these contain your own name. */
export function ownerNames(db: Db): string[] {
  const now = (db.prepare('SELECT name FROM accounts').all() as { name: string }[]).map((a) => a.name);
  const old = JSON.parse((db.prepare(`SELECT value FROM settings WHERE key = 'former_account_names'`).get() as { value: string } | undefined)?.value ?? '[]') as string[];
  return [...now, ...old];
}

/** Deletes an account with its transactions. Transfers into it from other accounts become ordinary bookings again. */
export function deleteAccount(db: Db, id: number): { transactions: number } {
  return db.transaction(() => {
    const n = (db.prepare('SELECT count(*) AS n FROM transactions WHERE account_id = ?').get(id) as { n: number }).n;
    if (db.prepare('SELECT 1 FROM accounts WHERE id = ?').get(id)) setExcluded(db, id, false); // ids are reused: a new account must not start excluded
    if (db.prepare('DELETE FROM accounts WHERE id = ?').run(id).changes === 0) throw new Error(`No account ${id}`);
    return { transactions: n };
  })();
}

export function createAccount(db: Db, input: { name: string; currency: string; kind: AccountKind }): number {
  minorDigits(input.currency); // validates the code
  return Number(db.prepare('INSERT INTO accounts (name, currency, kind) VALUES (?, ?, ?)').run(input.name.trim(), input.currency, input.kind).lastInsertRowid);
}

export function listCategories(db: Db): Category[] {
  return db.prepare('SELECT id, name, kind FROM categories ORDER BY kind, name').all() as Category[];
}

/** Names are compared ignoring case, as Keely looks them up that way. "Uncategorised …" is what bookings without one are called. */
function checkCategoryName(db: Db, name: string, own?: number): string {
  const n = name.trim();
  if (/^uncategori[sz]ed/i.test(n)) throw new Error('Category name not possible: Keel uses "Uncategorised" for bookings without a category.');
  if (listCategories(db).some((c) => c.id !== own && c.name.toLowerCase() === n.toLowerCase())) throw new Error(`Category name already used: ${n}`);
  return n;
}

export function createCategory(db: Db, input: { name: string; kind: CategoryKind }): number {
  const name = checkCategoryName(db, input.name);
  return Number(db.prepare('INSERT INTO categories (name, kind, original) VALUES (?, ?, ?)').run(name, input.kind, name).lastInsertRowid);
}

/** Only the name changes: bookings, rules and budget lines point to the category itself. */
export function renameCategory(db: Db, id: number, name: string): void {
  if (db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(checkCategoryName(db, name, id), id).changes === 0) throw new Error(`No category ${id}`);
}

/** Categories by the name they were made with. When two share it, the one still called that comes last and wins in a Map. */
export function categoriesByOriginal(db: Db): (Category & { original: string })[] {
  return db.prepare('SELECT id, name, kind, original FROM categories ORDER BY name = original, id').all() as (Category & { original: string })[];
}

export function listRules(db: Db): Rule[] {
  return db.prepare(`SELECT r.id, r.field, r.pattern, r.category_id AS categoryId, c.name AS categoryName
    FROM rules r JOIN categories c ON c.id = r.category_id ORDER BY r.id DESC`).all() as Rule[];
}

/** Adds a rule and re-applies all rules. Returns the rule id and how many transactions changed. */
export function createRule(db: Db, input: { field: RuleField; pattern: string; categoryId: number }): { id: number; changed: number; created: boolean; handed: number[] } {
  return db.transaction(() => {
    const pattern = input.pattern.trim(), p = pattern.toLowerCase();
    // The same rule again (a second click) is not stored twice: the newest rule with this text already says this category.
    const same = db.prepare('SELECT id, category_id AS categoryId FROM rules WHERE field = ? AND lower(pattern) = ? ORDER BY id DESC LIMIT 1').get(input.field, p) as { id: number; categoryId: number } | undefined;
    const created = same?.categoryId !== input.categoryId;
    const id = !created ? same!.id
      : Number(db.prepare('INSERT INTO rules (field, pattern, category_id) VALUES (?, ?, ?)').run(input.field, pattern, input.categoryId).lastInsertRowid);
    // Bookings set by hand to this same category that the rule covers follow the rules from now on, unless a more specific
    // rule would give them another category: those stay as set by hand.
    const handed = (db.prepare(`SELECT id FROM transactions WHERE category_source = 'manual' AND category_id = ?
      AND ((? != 'description' AND instr(lower(counterparty), ?) > 0) OR (? != 'counterparty' AND instr(lower(description), ?) > 0))`)
      .all(input.categoryId, input.field, p, input.field, p) as { id: number }[]).map((r) => r.id);
    const mark = db.prepare(`UPDATE transactions SET category_source = 'rule' WHERE id = ?`);
    for (const t of handed) mark.run(t);
    const changed = applyRules(db);
    const back = db.prepare(`UPDATE transactions SET category_id = ?, rule_id = NULL, category_source = 'manual' WHERE id = ? AND category_id IS NOT ?`);
    for (const t of handed) back.run(input.categoryId, t, input.categoryId);
    return { id, changed, created, handed };
  })();
}

export function deleteRule(db: Db, id: number): number {
  return db.transaction(() => {
    db.prepare('DELETE FROM rules WHERE id = ?').run(id);
    return applyRules(db);
  })();
}

/**
 * Sets the category of every transaction not categorised by hand. The most specific (longest) matching rule wins, so
 * "Storcenter" does not override "Uniqlo Storcenter"; among rules of the same length, the newest.
 */
export function applyRules(db: Db): number {
  const rules = db.prepare('SELECT id, field, lower(pattern) AS pattern, category_id AS categoryId FROM rules ORDER BY length(pattern) DESC, id DESC').all() as { id: number; field: RuleField; pattern: string; categoryId: number }[];
  const txs = db.prepare(`SELECT id, lower(counterparty) AS cp, lower(description) AS ds, category_id AS categoryId, rule_id AS ruleId
    FROM transactions WHERE category_source IS NULL OR category_source = 'rule'`).all() as { id: number; cp: string; ds: string; categoryId: number | null; ruleId: number | null }[];
  const update = db.prepare('UPDATE transactions SET category_id = ?, rule_id = ?, category_source = ? WHERE id = ?');
  let changed = 0;
  for (const t of txs) {
    const rule = rules.find((r) =>
      (r.field !== 'description' && t.cp.includes(r.pattern)) || (r.field !== 'counterparty' && t.ds.includes(r.pattern)));
    const categoryId = rule?.categoryId ?? null;
    const ruleId = rule?.id ?? null;
    if (categoryId !== t.categoryId || ruleId !== t.ruleId) {
      update.run(categoryId, ruleId, rule ? 'rule' : null, t.id);
      changed++;
    }
  }
  return changed;
}

/** Manual category; `null` hands the transaction back to the rules. */
export function setCategory(db: Db, transactionId: number, categoryId: number | null): void {
  db.transaction(() => {
    const r = db.prepare(`UPDATE transactions SET category_id = ?, rule_id = NULL, category_source = ? WHERE id = ?`)
      .run(categoryId, categoryId === null ? null : 'manual', transactionId);
    if (r.changes === 0) throw new Error(`No transaction ${transactionId}`);
    if (categoryId === null) applyRules(db);
  })();
}

/** Amount/date similarities are proposals in reconciliation.ts, never proof of an owned transfer. */
export function detectTransfers(_db: Db): number { return 0; }

/**
 * Imports parsed rows into an account. Identical rows on the same day are legitimate (two coffees),
 * so each row's fingerprint carries its occurrence number; re-importing an overlapping export skips
 * what is already there.
 */
export type ImportRow = BankRow & { ref?: string; counterpartyAccount?: string; source?: { provider: string; key: string; evidence: Record<string, unknown> } }; // ref: the bank's own id for the booking, when it gives one

export function importRows(db: Db, accountId: number, rows: ImportRow[]): { inserted: number; updated: number; duplicates: number; transfers: number; categorised: number } {
  return db.transaction(() => {
    if (!db.prepare('SELECT 1 FROM accounts WHERE id = ?').get(accountId)) throw new Error(`No account ${accountId}`);
    const insert = db.prepare(`INSERT OR IGNORE INTO transactions (account_id, booked_on, amount_minor, currency, counterparty, description, fingerprint)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    const seen = new Map<string, number>();
    let inserted = 0, updated = 0;
    for (const r of rows) {
      const base = [r.date, r.amount, r.currency, r.counterparty, r.description].join('\u001f');
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      const fingerprint = r.ref ? `ref\u001f${r.ref}\u001f${r.amount}` : `${base}\u001f${n}`;
      const sourceKey = r.source ? (r.source.key || `fingerprint\u001f${fingerprint}`) : null;
      const source = r.source ? db.prepare('SELECT id, transaction_id AS transactionId, evidence FROM transaction_sources WHERE account_id=? AND provider=? AND source_key=?')
        .get(accountId, r.source.provider, sourceKey) as { id: number; transactionId: number; evidence: string } | undefined : undefined;
      let transactionId = source?.transactionId;
      // Attach stable evidence to a pre-upgrade row with the same immutable reference, even after a correction.
      if (!transactionId && r.source && r.ref) {
        const prefix = `ref\u001f${r.ref}\u001f`;
        const legacy = db.prepare(`SELECT id FROM transactions WHERE account_id=? AND substr(fingerprint,1,?)=?
          AND NOT EXISTS (SELECT 1 FROM transaction_sources WHERE transaction_id=transactions.id)`).all(accountId, prefix.length, prefix) as {id:number}[];
        if (legacy.length > 1) throw new Error('Multiple existing transactions share a bank reference; review duplicates before syncing.');
        transactionId = legacy[0]?.id;
      }
      if (!transactionId && r.source) {
        // Exact one-to-one adoption of an identical CSV row (or a legacy volatile-ID row).
        // Never merge two different immutable references based on content alone.
        const candidates = db.prepare(`SELECT id FROM transactions WHERE account_id=? AND booked_on=? AND amount_minor=? AND currency=?
          AND counterparty=? AND description=? AND (? OR substr(fingerprint,1,4) != 'ref' || char(31))
          AND NOT EXISTS (SELECT 1 FROM transaction_sources s WHERE s.transaction_id=transactions.id)
          ORDER BY id`).all(accountId,r.date,r.amount,r.currency,r.counterparty,r.description,r.ref ? 0 : 1) as {id:number}[];
        transactionId=candidates[0]?.id;
      }
      if (!transactionId && !r.source && !r.ref) {
        // A CSV export of already-synced rows must not create a second set of money.
        const candidates=db.prepare(`SELECT id FROM transactions WHERE account_id=? AND booked_on=? AND amount_minor=? AND currency=?
          AND counterparty=? AND description=? ORDER BY id`).all(accountId,r.date,r.amount,r.currency,r.counterparty,r.description) as {id:number}[];
        transactionId=candidates[n-1]?.id;
      }
      if (!transactionId) {
        const result = insert.run(accountId, r.date, r.amount, r.currency, r.counterparty, r.description, fingerprint);
        inserted += result.changes;
        transactionId = Number((db.prepare('SELECT id FROM transactions WHERE account_id=? AND fingerprint=?').get(accountId, fingerprint) as {id:number}).id);
      }
      if (r.source) {
        const previous = db.prepare('SELECT booked_on AS day, amount_minor AS amount, currency, counterparty, description FROM transactions WHERE id=?').get(transactionId) as {day:string;amount:number;currency:string;counterparty:string;description:string};
        const evidence = { ...(source ? JSON.parse(source.evidence) : {}), ...Object.fromEntries(Object.entries(r.source.evidence).filter(([,v]) => v !== null && v !== undefined)) };
        const encoded = JSON.stringify(evidence);
        if (previous.amount !== r.amount || previous.currency !== r.currency || previous.day !== r.date) {
          // A corrected amount/date needs a fresh review of any links that depended on it.
          db.prepare(`INSERT INTO reconciliation_history(kind,transaction_id,target_id,action)
            SELECT kind,transaction_id,target_id,'source corrected' FROM reconciliation_decisions
            WHERE status='confirmed' AND (transaction_id=? OR (kind='transfer' AND target_id=?))`).run(transactionId, transactionId);
          db.prepare(`UPDATE reconciliation_decisions SET status='rejected' WHERE status='confirmed' AND (transaction_id=? OR (kind='transfer' AND target_id=?))`).run(transactionId, transactionId);
          db.prepare('UPDATE transactions SET transfer_peer_id=NULL WHERE id=? OR transfer_peer_id=?').run(transactionId, transactionId);
        }
        // Missing enrichment must not erase useful evidence or a manual category.
        const counterparty = r.counterparty || previous.counterparty;
        const description = r.description || previous.description;
        if (previous.amount !== r.amount || previous.currency !== r.currency || previous.day !== r.date || counterparty !== previous.counterparty || description !== previous.description) updated++;
        db.prepare(`UPDATE transactions SET booked_on=?, amount_minor=?, currency=?, counterparty=?, description=?, counterparty_account=coalesce(?,counterparty_account) WHERE id=?`)
          .run(r.date, r.amount, r.currency, counterparty, description, r.counterpartyAccount ?? null, transactionId);
        const now = new Date().toISOString();
        if (source && source.evidence !== encoded) db.prepare('INSERT INTO transaction_source_revisions(source_id,evidence,observed_at) VALUES(?,?,?)').run(source.id, source.evidence, now);
        db.prepare(`INSERT INTO transaction_sources(account_id,transaction_id,provider,source_key,evidence,fetched_at) VALUES(?,?,?,?,?,?)
          ON CONFLICT(account_id,provider,source_key) DO UPDATE SET evidence=excluded.evidence,fetched_at=excluded.fetched_at`)
          .run(accountId, transactionId, r.source.provider, sourceKey, encoded, now);
      }
    }
    const categorised = applyRules(db);
    const transfers = detectTransfers(db);
    return { inserted, updated, duplicates: rows.length - inserted, transfers, categorised };
  })();
}

export interface TransactionFilter {
  from?: string; // YYYY-MM-DD inclusive
  to?: string; // YYYY-MM-DD inclusive
  accountId?: number;
  categoryId?: number;
  uncategorised?: boolean;
  query?: string;
  direction?: 'in' | 'out';
  minAmount?: number; // minor units, compared with the amount's size whatever its sign
  maxAmount?: number;
  currency?: string;
  source?: 'manual' | 'rule' | 'auto' | 'transfer';
  limit?: number;
  offset?: number;
}

export function listTransactions(db: Db, f: TransactionFilter = {}): { total: number; items: Transaction[] } {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (f.from) { where.push('t.booked_on >= ?'); args.push(f.from); }
  if (f.to) { where.push('t.booked_on <= ?'); args.push(f.to); }
  if (f.accountId) { where.push('t.account_id = ?'); args.push(f.accountId); }
  if (f.categoryId) { where.push('t.category_id = ?'); args.push(f.categoryId); }
  if (!f.accountId) where.push(included()); // an excluded account's own bookings can still be opened on purpose
  if (f.uncategorised) where.push(`t.category_id IS NULL AND NOT ${paired()} AND NOT EXISTS (SELECT 1 FROM reconciliation_decisions r WHERE r.transaction_id=t.id AND r.status='confirmed' AND r.kind IN ('trade','physical'))`);
  if (f.direction) where.push(f.direction === 'in' ? 't.amount_minor > 0' : 't.amount_minor < 0');
  if (f.minAmount !== undefined) { where.push('abs(t.amount_minor) >= ?'); args.push(f.minAmount); }
  if (f.maxAmount !== undefined) { where.push('abs(t.amount_minor) <= ?'); args.push(f.maxAmount); }
  if (f.currency) { where.push('t.currency = ?'); args.push(f.currency.toUpperCase()); }
  if (f.source === 'transfer') where.push(paired());
  else if (f.source === 'manual') where.push("t.category_source = 'manual'");
  else if (f.source === 'auto') where.push('EXISTS (SELECT 1 FROM ai_suggestions s WHERE s.rule_id = t.rule_id AND s.auto = 1)');
  else if (f.source === 'rule') where.push("t.category_source = 'rule' AND NOT EXISTS (SELECT 1 FROM ai_suggestions s WHERE s.rule_id = t.rule_id AND s.auto = 1)");
  if (f.query) {
    where.push(`(t.counterparty LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\')`);
    const q = `%${f.query.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
    args.push(q, q);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (db.prepare(`SELECT count(*) AS n FROM transactions t ${w}`).get(...args) as { n: number }).n;
  const limit = Math.min(Math.max(f.limit ?? 100, 1), 500);
  const items = db.prepare(`SELECT t.id, t.account_id AS accountId, a.name AS accountName, t.booked_on AS bookedOn, t.amount_minor AS amount,
      t.currency, t.counterparty, t.description, t.category_id AS categoryId, c.name AS categoryName,
      t.category_source AS categorySource, t.rule_id AS ruleId, CASE WHEN ${paired()} THEN t.transfer_peer_id END AS transferPeerId,
      t.amount_minor < 0 AND coalesce((SELECT amount_minor FROM transactions p WHERE p.id = t.transfer_peer_id), 0) < 0 AS samePayment,
      EXISTS (SELECT 1 FROM ai_suggestions s WHERE s.rule_id = t.rule_id AND s.auto = 1) AS autoCategorised,
      (SELECT kind FROM reconciliation_decisions r WHERE r.transaction_id=t.id AND r.status='confirmed' AND r.kind IN ('trade','physical')) AS purchaseKind
    FROM transactions t JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id
    ${w} ORDER BY t.booked_on DESC, t.id DESC LIMIT ? OFFSET ?`).all(...args, limit, Math.max(f.offset ?? 0, 0)) as Transaction[];
  return { total, items };
}

/** Where money went in a month range: spending per counterparty (bank accounts, no transfers or investing), largest first. */
export function topCounterparties(db: Db, firstDay: string, lastDay: string, currency: string, limit = 8): { name: string; amount: number; count: number }[] {
  const rows = db.prepare(`SELECT coalesce(nullif(trim(t.counterparty), ''), nullif(trim(substr(t.description, 1, 40)), ''), 'Unknown') AS who,
      -sum(t.amount_minor) AS amount, count(*) AS count
    FROM transactions t JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id
    WHERE a.kind = 'bank' AND t.amount_minor < 0 AND NOT ${paired()} AND ${included()} AND t.currency = ?
      AND NOT EXISTS (SELECT 1 FROM reconciliation_decisions r WHERE r.transaction_id=t.id AND r.status='confirmed' AND r.kind IN ('trade','physical'))
      AND (c.kind IS NULL OR c.kind = 'expense') AND t.booked_on BETWEEN ? AND ?
    GROUP BY lower(who) ORDER BY amount DESC LIMIT ?`).all(currency, firstDay, lastDay, Math.min(Math.max(limit, 1), 50)) as { who: string; amount: number; count: number }[];
  return rows.map(({ who, ...r }) => ({ name: who, ...r }));
}

/**
 * The merchant part of a booking text. References that change with every payment ("STADION 12345678",
 * "Museum Indg. - 123456789") are cut at the first word with four or more digits, so those bookings form one group and
 * the rule (a "contains" match) covers them all. Original spacing is kept so the rule still matches.
 */
export function merchantOf(text: string): string {
  const t = text.trim();
  for (const m of t.matchAll(/\S+/g)) {
    if ((m[0].match(/\d/g)?.length ?? 0) < 4) continue;
    const head = t.slice(0, m.index).replace(/[\s\-–:,.#*/]+$/, '');
    return head.length >= 3 ? head : t;
  }
  return t;
}

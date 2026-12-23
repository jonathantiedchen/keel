// Encrypted SQLite (SQLCipher format). The key is 256 random bits kept in the OS keychain, never on disk.
import Database from 'better-sqlite3-multiple-ciphers';
import { Entry } from '@napi-rs/keyring';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export type Db = Database.Database;

export const dataDir = () => process.env.KEEL_DATA_DIR ?? join(homedir(), '.keel');
export const defaultDbPath = () => join(dataDir(), 'keel.db');

const MIGRATIONS = [
  `CREATE TABLE accounts (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL UNIQUE,
     currency TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('bank', 'broker')),
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE categories (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL UNIQUE,
     kind TEXT NOT NULL CHECK (kind IN ('income', 'expense', 'investment', 'transfer'))
   );
   CREATE TABLE rules (
     id INTEGER PRIMARY KEY,
     field TEXT NOT NULL CHECK (field IN ('counterparty', 'description', 'any')),
     pattern TEXT NOT NULL CHECK (length(trim(pattern)) > 0),
     category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE transactions (
     id INTEGER PRIMARY KEY,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     booked_on TEXT NOT NULL,
     amount_minor INTEGER NOT NULL,
     currency TEXT NOT NULL,
     counterparty TEXT NOT NULL DEFAULT '',
     description TEXT NOT NULL DEFAULT '',
     category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
     category_source TEXT CHECK (category_source IN ('rule', 'manual')),
     rule_id INTEGER REFERENCES rules(id) ON DELETE SET NULL,
     transfer_peer_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
     fingerprint TEXT NOT NULL,
     imported_at TEXT NOT NULL DEFAULT (datetime('now')),
     UNIQUE (account_id, fingerprint)
   );
   CREATE INDEX transactions_booked_on ON transactions(booked_on);
   INSERT INTO categories (name, kind) VALUES
     ('Salary', 'income'), ('Other income', 'income'),
     ('Housing', 'expense'), ('Groceries', 'expense'), ('Dining out', 'expense'), ('Transport', 'expense'),
     ('Shopping', 'expense'), ('Subscriptions', 'expense'), ('Health', 'expense'), ('Travel', 'expense'),
     ('Other expenses', 'expense'),
     ('Investments', 'investment'),
     ('Internal transfer', 'transfer'), ('Securities trade', 'transfer');`,
  // v2: bank connections (Enable Banking). Secrets in settings live inside the encrypted file.
  `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE connections (
     id INTEGER PRIMARY KEY,
     provider TEXT NOT NULL DEFAULT 'enablebanking',
     bank TEXT NOT NULL,
     country TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'expired', 'failed')),
     state TEXT UNIQUE,
     session_id TEXT,
     valid_until TEXT,
     last_synced_at TEXT,
     last_error TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   ALTER TABLE accounts ADD COLUMN connection_id INTEGER REFERENCES connections(id) ON DELETE SET NULL;
   ALTER TABLE accounts ADD COLUMN external_uid TEXT;
   ALTER TABLE accounts ADD COLUMN external_hash TEXT;
   ALTER TABLE accounts ADD COLUMN synced_to TEXT;`,
  // v3: securities trades (from a pytr export). Shares are integer billionths, money integer minor units.
  `CREATE TABLE trades (
     id INTEGER PRIMARY KEY,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     occurred_at TEXT NOT NULL,
     type TEXT NOT NULL,
     isin TEXT NOT NULL,
     name TEXT NOT NULL DEFAULT '',
     shares_nano INTEGER NOT NULL DEFAULT 0,
     amount_minor INTEGER NOT NULL DEFAULT 0,
     fees_minor INTEGER NOT NULL DEFAULT 0,
     taxes_minor INTEGER NOT NULL DEFAULT 0,
     currency TEXT NOT NULL,
     fingerprint TEXT NOT NULL,
     UNIQUE (account_id, fingerprint)
   );
   CREATE INDEX trades_isin ON trades(isin, occurred_at);`,
  // v4: latest market value per asset (ISIN, crypto symbol or provider holding key), replaced on every sync.
  `CREATE TABLE market_values (
     asset TEXT NOT NULL,
     currency TEXT NOT NULL,
     value_minor INTEGER NOT NULL,
     price TEXT,
     quoted_at TEXT,
     source TEXT NOT NULL,
     updated_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (asset, currency)
   );`,
  // v5: physical precious metals you hold yourself, valued from a spot price per kilogram of fine metal.
  `CREATE TABLE physical_assets (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL CHECK (length(trim(name)) > 0),
     metal TEXT NOT NULL CHECK (metal IN ('gold', 'silver')),
     pieces INTEGER NOT NULL DEFAULT 1 CHECK (pieces > 0),
     weight_mg INTEGER NOT NULL CHECK (weight_mg > 0),
     purity INTEGER NOT NULL CHECK (purity BETWEEN 1 AND 10000),
     bought_on TEXT,
     cost_minor INTEGER NOT NULL DEFAULT 0 CHECK (cost_minor >= 0),
     currency TEXT NOT NULL,
     note TEXT NOT NULL DEFAULT '',
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE metal_prices (
     metal TEXT NOT NULL,
     currency TEXT NOT NULL,
     per_kg_minor INTEGER NOT NULL,
     as_of TEXT NOT NULL,
     source TEXT NOT NULL,
     fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (metal, currency)
   );`,
  // v6: ECB reference rates (units of currency per euro), only to recognise transfers between currencies.
  `CREATE TABLE fx_rates (
     day TEXT NOT NULL,
     currency TEXT NOT NULL,
     per_eur REAL NOT NULL CHECK (per_eur > 0),
     PRIMARY KEY (day, currency)
   );`,
  // v7: category suggestions from the AI, waiting for review. Accepting one creates a rule.
  `CREATE TABLE ai_suggestions (
     id INTEGER PRIMARY KEY,
     group_key TEXT NOT NULL UNIQUE,
     label TEXT NOT NULL,
     count INTEGER NOT NULL,
     total_minor INTEGER NOT NULL,
     currency TEXT NOT NULL,
     category_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,
     field TEXT NOT NULL CHECK (field IN ('counterparty', 'description', 'any')),
     pattern TEXT NOT NULL,
     confidence TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low')),
     reason TEXT NOT NULL DEFAULT '',
     status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
     model TEXT NOT NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );`,
  // v8: the latest balance a bank reports for an account (Enable Banking), for net worth.
  `ALTER TABLE accounts ADD COLUMN balance_minor INTEGER;
   ALTER TABLE accounts ADD COLUMN balance_currency TEXT;
   ALTER TABLE accounts ADD COLUMN balance_at TEXT;`,
  // v9: source evidence and typed balance observations for reconciliation.
  `ALTER TABLE accounts ADD COLUMN bank_details TEXT;
   ALTER TABLE accounts ADD COLUMN balance_type TEXT;
   ALTER TABLE accounts ADD COLUMN balance_fetched_at TEXT;
   ALTER TABLE accounts ADD COLUMN balance_error TEXT;
   ALTER TABLE transactions ADD COLUMN counterparty_account TEXT;
   CREATE TABLE transaction_sources (
     id INTEGER PRIMARY KEY,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
     provider TEXT NOT NULL,
     source_key TEXT NOT NULL,
     evidence TEXT NOT NULL,
     fetched_at TEXT NOT NULL,
     UNIQUE(account_id, provider, source_key)
   );
   CREATE TABLE transaction_source_revisions (
     id INTEGER PRIMARY KEY,
     source_id INTEGER NOT NULL REFERENCES transaction_sources(id) ON DELETE CASCADE,
     evidence TEXT NOT NULL,
     observed_at TEXT NOT NULL
   );
   CREATE TABLE balance_observations (
     id INTEGER PRIMARY KEY,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     balance_type TEXT NOT NULL,
     amount_minor INTEGER NOT NULL,
     currency TEXT NOT NULL,
     reference_at TEXT,
     fetched_at TEXT NOT NULL
   );
   CREATE TABLE reconciliation_decisions (
     id INTEGER PRIMARY KEY,
     kind TEXT NOT NULL CHECK(kind IN ('transfer', 'trade', 'physical')),
     transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
     target_id INTEGER NOT NULL,
     status TEXT NOT NULL CHECK(status IN ('confirmed', 'rejected')),
     decided_at TEXT NOT NULL DEFAULT (datetime('now')),
     UNIQUE(kind, transaction_id, target_id)
   );
   CREATE UNIQUE INDEX one_confirmed_target ON reconciliation_decisions(kind, target_id) WHERE status = 'confirmed';
   CREATE UNIQUE INDEX one_confirmed_payment ON reconciliation_decisions(transaction_id) WHERE status = 'confirmed';
   CREATE TABLE reconciliation_history (
     id INTEGER PRIMARY KEY,
     kind TEXT NOT NULL, transaction_id INTEGER NOT NULL, target_id INTEGER NOT NULL,
     action TEXT NOT NULL, recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   `,
  // v10: remove links when their polymorphic target is deleted (including existing v9 databases).
  `CREATE TRIGGER IF NOT EXISTS remove_physical_links AFTER DELETE ON physical_assets BEGIN
     DELETE FROM reconciliation_decisions WHERE kind='physical' AND target_id=OLD.id;
   END;
   CREATE TRIGGER IF NOT EXISTS remove_trade_links AFTER DELETE ON trades BEGIN
     DELETE FROM reconciliation_decisions WHERE kind='trade' AND target_id=OLD.id;
   END;
   CREATE TRIGGER IF NOT EXISTS remove_transfer_links AFTER DELETE ON transactions BEGIN
     DELETE FROM reconciliation_decisions WHERE kind='transfer' AND target_id=OLD.id;
   END;`,
  // v11: changed purchase facts invalidate confirmations based on the previous facts.
  `CREATE TRIGGER invalidate_physical_links AFTER UPDATE OF cost_minor,currency,bought_on ON physical_assets
   WHEN OLD.cost_minor IS NOT NEW.cost_minor OR OLD.currency IS NOT NEW.currency OR OLD.bought_on IS NOT NEW.bought_on BEGIN
     INSERT INTO reconciliation_history(kind,transaction_id,target_id,action)
       SELECT kind,transaction_id,target_id,'purchase corrected' FROM reconciliation_decisions
       WHERE kind='physical' AND target_id=OLD.id AND status='confirmed';
     UPDATE reconciliation_decisions SET status='rejected',decided_at=datetime('now') WHERE kind='physical' AND target_id=OLD.id AND status='confirmed';
   END;
   CREATE TRIGGER invalidate_trade_links AFTER UPDATE OF amount_minor,currency,occurred_at,type,account_id ON trades
   WHEN OLD.amount_minor IS NOT NEW.amount_minor OR OLD.currency IS NOT NEW.currency OR OLD.occurred_at IS NOT NEW.occurred_at
     OR OLD.type IS NOT NEW.type OR OLD.account_id IS NOT NEW.account_id BEGIN
     INSERT INTO reconciliation_history(kind,transaction_id,target_id,action)
       SELECT kind,transaction_id,target_id,'purchase corrected' FROM reconciliation_decisions
       WHERE kind='trade' AND target_id=OLD.id AND status='confirmed';
     UPDATE reconciliation_decisions SET status='rejected',decided_at=datetime('now') WHERE kind='trade' AND target_id=OLD.id AND status='confirmed';
   END;`,
  // v12: manually confirmed allocations of existing cash, never additional assets.
  `CREATE TABLE goals (
     id INTEGER PRIMARY KEY,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
     name TEXT NOT NULL CHECK(length(trim(name))>0),
     target_minor INTEGER NOT NULL CHECK(target_minor>0),
     reserved_minor INTEGER NOT NULL CHECK(reserved_minor>=0),
     confirmed_on TEXT NOT NULL,
     note TEXT NOT NULL DEFAULT '',
     archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE goal_history (
     id INTEGER PRIMARY KEY,
     goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
     target_minor INTEGER NOT NULL,
     reserved_minor INTEGER NOT NULL,
     confirmed_on TEXT NOT NULL,
     action TEXT NOT NULL,
     recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
   );`,
  // AI keys and models are now stored per provider; the existing ones were Anthropic's.
  `UPDATE settings SET key = 'ai_key_anthropic' WHERE key = 'ai_api_key';
   UPDATE settings SET key = 'ai_model_anthropic' WHERE key = 'ai_model';`,
  `INSERT OR IGNORE INTO categories (name, kind) VALUES ('Leisure', 'expense');`,
  // Automatic categorisation: the decision model's probability, the rule an accepted suggestion created (so it can be
  // undone), and whether it was applied without review.
  `ALTER TABLE ai_suggestions ADD COLUMN score REAL;
   ALTER TABLE ai_suggestions ADD COLUMN rule_id INTEGER REFERENCES rules(id) ON DELETE SET NULL;
   ALTER TABLE ai_suggestions ADD COLUMN auto INTEGER NOT NULL DEFAULT 0;`,
  `INSERT OR IGNORE INTO categories (name, kind) VALUES ('Insurance', 'expense');`,
  // Merchants are now grouped without their changing reference numbers: ask again about what was still open.
  `DELETE FROM ai_suggestions WHERE status = 'pending' OR (status = 'rejected' AND model = 'pipeline');`,
  // Change in the whole position's value since the previous close, as Parqet reports it for the 1-day interval.
  `ALTER TABLE market_values ADD COLUMN day_start_minor INTEGER;
   ALTER TABLE market_values ADD COLUMN day_gain_minor INTEGER;`,
  // Gifts: a category of its own. Merchants no category fitted before are asked about again on the next run.
  `INSERT OR IGNORE INTO categories (name, kind) VALUES ('Gifts', 'expense');
   DELETE FROM ai_suggestions WHERE status = 'rejected' AND model = 'pipeline';`,
  // One value per asset and source: the same coin or share held with two providers adds up instead of overwriting.
  `CREATE TABLE market_values_by_source (
     asset TEXT NOT NULL,
     currency TEXT NOT NULL,
     value_minor INTEGER NOT NULL,
     price TEXT,
     quoted_at TEXT,
     source TEXT NOT NULL,
     updated_at TEXT NOT NULL DEFAULT (datetime('now')),
     day_start_minor INTEGER,
     day_gain_minor INTEGER,
     PRIMARY KEY (asset, currency, source)
   );
   INSERT INTO market_values_by_source SELECT asset, currency, value_minor, price, quoted_at, source, updated_at, day_start_minor, day_gain_minor FROM market_values;
   DROP TABLE market_values;
   ALTER TABLE market_values_by_source RENAME TO market_values;`,
  // What the ledger cannot see (property, vehicles, pensions) and what you owe (loans, mortgages, card debt), valued by
  // hand; and one net worth figure per day, so it can be charted over time.
  `CREATE TABLE manual_items (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL CHECK (length(trim(name)) > 0),
     kind TEXT NOT NULL CHECK (kind IN ('property', 'vehicle', 'pension', 'other_asset', 'mortgage', 'loan', 'credit_card', 'other_debt')),
     value_minor INTEGER NOT NULL CHECK (value_minor >= 0),
     currency TEXT NOT NULL,
     as_of TEXT NOT NULL,
     note TEXT NOT NULL DEFAULT '',
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE net_worth_history (
     day TEXT PRIMARY KEY,
     currency TEXT NOT NULL,
     total_minor INTEGER NOT NULL,
     cash_minor INTEGER NOT NULL,
     investments_minor INTEGER NOT NULL,
     metals_minor INTEGER NOT NULL,
     other_minor INTEGER NOT NULL,
     debts_minor INTEGER NOT NULL,
     approx INTEGER NOT NULL CHECK (approx IN (0, 1))
   );`,
  // More kinds of hand-valued assets: watches and jewellery, art and collectibles, a business stake, money owed to you,
  // cash outside a bank. SQLite cannot change a CHECK, so the table is rebuilt with the same rows.
  `CREATE TABLE manual_items_new (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL CHECK (length(trim(name)) > 0),
     kind TEXT NOT NULL CHECK (kind IN ('property', 'vehicle', 'pension', 'valuables', 'collectible', 'business', 'receivable', 'cash_outside', 'other_asset',
       'mortgage', 'loan', 'credit_card', 'other_debt')),
     value_minor INTEGER NOT NULL CHECK (value_minor >= 0),
     currency TEXT NOT NULL,
     as_of TEXT NOT NULL,
     note TEXT NOT NULL DEFAULT '',
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   INSERT INTO manual_items_new SELECT id, name, kind, value_minor, currency, as_of, note, created_at FROM manual_items;
   DROP TABLE manual_items;
   ALTER TABLE manual_items_new RENAME TO manual_items;`,
  // Every valuation of a hand-valued item, one per day, so its value can be followed over time. Starts with today's values.
  `CREATE TABLE manual_values (
     item_id INTEGER NOT NULL REFERENCES manual_items(id) ON DELETE CASCADE,
     as_of TEXT NOT NULL,
     value_minor INTEGER NOT NULL CHECK (value_minor >= 0),
     PRIMARY KEY (item_id, as_of)
   );
   INSERT INTO manual_values (item_id, as_of, value_minor) SELECT id, as_of, value_minor FROM manual_items;`,
  // A local log of AI requests (feature, model, time, tokens, errors) and the chat's lookups. Prompts and answers are not kept.
  `CREATE TABLE ai_calls (
     id INTEGER PRIMARY KEY,
     at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
     feature TEXT NOT NULL,
     provider TEXT NOT NULL DEFAULT '',
     model TEXT NOT NULL DEFAULT '',
     ms INTEGER NOT NULL DEFAULT 0,
     input_tokens INTEGER,
     output_tokens INTEGER,
     ok INTEGER NOT NULL CHECK (ok IN (0, 1)),
     error TEXT NOT NULL DEFAULT '',
     detail TEXT NOT NULL DEFAULT ''
   );`,
  // Five asset types instead of nine (art joins valuables; a business stake, money owed and cash join other), and
  // estimates: an item may say how Keel estimates its value, and each valuation says whether you or Keel made it.
  `UPDATE manual_items SET kind = 'valuables' WHERE kind = 'collectible';
   UPDATE manual_items SET kind = 'other_asset' WHERE kind IN ('business', 'receivable', 'cash_outside');
   ALTER TABLE manual_items ADD COLUMN estimate TEXT NOT NULL DEFAULT '';
   ALTER TABLE manual_values ADD COLUMN source TEXT NOT NULL DEFAULT 'you' CHECK (source IN ('you', 'estimate'));`,
  // A goal may be a whole account (a savings account, say): what is set aside is then its bank balance, not a confirmed amount.
  `ALTER TABLE goals ADD COLUMN whole_account INTEGER NOT NULL DEFAULT 0 CHECK (whole_account IN (0, 1));`,
  // Payments entered by hand, before the bookings show a rhythm. every_months 0: only once. The amount is what goes out.
  `CREATE TABLE expected_payments (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
     currency TEXT NOT NULL,
     due_on TEXT NOT NULL,
     every_months INTEGER NOT NULL CHECK (every_months IN (0, 1, 3, 6, 12))
   );`,
  // What accepting a suggestion changed, so it can be taken back completely.
  `ALTER TABLE ai_suggestions ADD COLUMN undo TEXT;`,
  // The name a category was made with. It stays when the category is renamed, and is what the code goes by (Salary, Housing …).
  // A later migration that adds a category must fill it too.
  `ALTER TABLE categories ADD COLUMN original TEXT;
   UPDATE categories SET original = name;`,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

/** Reads the database key from the keychain, creating one only when no database exists yet. */
export function keychainKey(path: string, KeyEntry: new (...args: ConstructorParameters<typeof Entry>) => Pick<Entry, 'getPassword' | 'setPassword'> = Entry): string {
  try {
    // Linux: without this option the key silently goes to kernel memory when no password store runs, and is gone after a restart.
    const entry = new KeyEntry('keel', `db-key:${path}`, { linux: { store: 'secret-service' } });
    const key = entry.getPassword();
    if (key) return key;
    if (!existsSync(path)) {
      const created = randomBytes(32).toString('hex');
      entry.setPassword(created);
      return created;
    }
  } catch (e) {
    throw new Error(`Keel cannot use this computer's keychain, where it keeps the key to your data (${(e as Error).message}).${process.platform === 'linux' ? ' On Linux it needs a running, unlocked password store such as GNOME Keyring, KWallet or KeePassXC.' : ''}`);
  }
  throw new Error(`The keychain has no key for the existing database ${path}, so Keel cannot open it and leaves it as it is. To go on from a backup, see "If the keychain has lost the key" in docs/backups.md.`);
}

/**
 * Copies the database before a schema upgrade, so an older build can still be used: stop Keel and copy the file back
 * over keel.db (it opens with the same keychain key). Keeps the newest KEEP copies.
 */
export function backupBeforeUpgrade(db: Db, path: string, from: number, to: number, keep = 3): string {
  const dir = join(dirname(path), 'backups');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  db.pragma('wal_checkpoint(TRUNCATE)'); // everything in the main file, so one copy is complete
  const file = join(dir, `before-upgrade-${new Date().toISOString().replace(/[:.]/g, '-')}-v${from}-to-v${to}.db`);
  copyFileSync(path, file);
  const old = readdirSync(dir).filter((f) => f.startsWith('before-upgrade-') && f.endsWith('.db')).sort(); // timestamp first, so oldest first
  for (const f of old.slice(0, Math.max(0, old.length - keep))) rmSync(join(dir, f));
  return file;
}

/** Runs the migrations a database has not had yet, up to schema version `to`. */
export function migrate(db: Db, to = SCHEMA_VERSION): void {
  for (let v = db.pragma('user_version', { simple: true }) as number; v < to; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}

export interface OpenOptions {
  path?: string; // ':memory:' for tests (unencrypted)
  queryOnly?: boolean; // for the MCP server: no writes, no migrations
}

export function openDb({ path = defaultDbPath(), queryOnly = false }: OpenOptions = {}): Db {
  const memory = path === ':memory:';
  if (!memory) mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
  const key = memory ? undefined : keychainKey(path);
  const db = new Database(path);
  if (key) {
    db.pragma(`cipher='sqlcipher'`);
    db.pragma(`key='${key}'`); // hex only, so no quoting issues
  }
  try {
    db.prepare('SELECT count(*) FROM sqlite_master').get();
  } catch (e) {
    db.close();
    throw new Error(`Cannot decrypt ${path}: wrong key or not a Keel database (${(e as Error).message})`);
  }
  db.pragma('foreign_keys = ON');
  const version = db.pragma('user_version', { simple: true }) as number;
  if (queryOnly) {
    if (version !== SCHEMA_VERSION) {
      db.close();
      throw new Error(`Database schema is v${version}, this build expects v${SCHEMA_VERSION}. Start the app once to migrate.`);
    }
    db.pragma('query_only = ON');
    return db;
  }
  if (!memory) db.pragma('journal_mode = WAL');
  if (version > SCHEMA_VERSION) {
    db.close();
    throw new Error(`Database schema v${version} is newer than this build (v${SCHEMA_VERSION}). Update Keel, or restore the copy saved before the upgrade from ${join(dirname(path), 'backups')}.`);
  }
  if (!memory && version > 0 && version < SCHEMA_VERSION) backupBeforeUpgrade(db, path, version, SCHEMA_VERSION);
  migrate(db);
  return db;
}

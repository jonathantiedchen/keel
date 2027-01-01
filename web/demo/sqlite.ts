// The website demo's database: the few parts of better-sqlite3 Keel uses, on SQLite's own browser build. In memory only.
import sqlite3InitModule, { type Database as Sqlite, type PreparedStatement } from '@sqlite.org/sqlite-wasm';

const sqlite3 = await sqlite3InitModule();
type Row = Record<string, unknown>;

class Statement {
  #st: PreparedStatement;
  #db: Sqlite;
  #raw = false;
  constructor(db: Sqlite, st: PreparedStatement) { this.#db = db; this.#st = st; }
  raw() { this.#raw = true; return this; }

  #read(args: unknown[], max: number): unknown[] {
    const st = this.#st, rows: unknown[] = [];
    const named = args.find((a): a is Row => typeof a === 'object' && a !== null && !Array.isArray(a));
    const listed = args.filter((a) => a !== named).flat();
    try {
      for (let i = 1, next = 0; i <= st.parameterCount; i++) {
        const name = sqlite3.capi.sqlite3_bind_parameter_name(st.pointer!, i);
        const value = name ? named?.[name.slice(1)] : listed[next++];
        if (value === undefined) throw new Error(`Missing value for parameter ${name ?? i}`);
        st.bind(i, value as string | number | null);
      }
      while (rows.length < max && st.step()) if (st.columnCount) rows.push(this.#raw ? st.get([]) : st.get({}));
      return rows;
    } finally { st.reset(true); }
  }
  all(...args: unknown[]) { return this.#read(args, Infinity); }
  get(...args: unknown[]) { return this.#read(args, 1)[0]; }
  run(...args: unknown[]) {
    const before = this.#db.changes(true);
    this.#read(args, Infinity);
    return { changes: this.#db.changes(true) === before ? 0 : this.#db.changes(), lastInsertRowid: Number(sqlite3.capi.sqlite3_last_insert_rowid(this.#db.pointer!)) };
  }
}

export default class Database {
  #db = new sqlite3.oo1.DB(':memory:');
  #statements = new Map<string, PreparedStatement>(); // the browser build never frees a statement by itself
  #depth = 0;

  prepare(sql: string) {
    let st = this.#statements.get(sql);
    if (!st) this.#statements.set(sql, st = this.#db.prepare(sql));
    return new Statement(this.#db, st);
  }
  exec(sql: string) { this.#db.exec(sql); return this; }
  pragma(text: string, { simple = false } = {}) {
    const rows = this.#db.exec(`PRAGMA ${text}`, { returnValue: 'resultRows', rowMode: 'object' }) as Row[];
    return simple ? Object.values(rows[0] ?? {})[0] : rows;
  }
  transaction<A extends unknown[], R>(fn: (...args: A) => R) {
    const run = (...args: A): R => {
      const [begin, commit, undo] = this.#depth ? ['SAVEPOINT s', 'RELEASE s', 'ROLLBACK TO s; RELEASE s'] : ['BEGIN', 'COMMIT', 'ROLLBACK'];
      this.#db.exec(begin!);
      this.#depth++;
      try { const result = fn(...args); this.#db.exec(commit!); return result; }
      catch (e) { this.#db.exec(undo!); throw e; }
      finally { this.#depth--; }
    };
    return Object.assign(run, { immediate: run });
  }
  close() { this.#db.close(); }
}

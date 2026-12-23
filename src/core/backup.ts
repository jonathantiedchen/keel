// Portable logical snapshots. SQL and schema definitions never come from a backup.
// All ledger data (including connection secrets) is authenticated and encrypted.
import { createCipheriv, createDecipheriv, randomBytes, scrypt, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { dataDir, migrate, SCHEMA_VERSION, type Db } from './db.ts';

const FORMAT = 'keel-backup-v1';
const AAD = Buffer.from(FORMAT);
export const MAX_BACKUP_BYTES = 18 * 1024 * 1024;
type Value = string | number | null;
interface Table { name: string; columns: string[]; rows: Value[][] }
interface Snapshot { format: typeof FORMAT; schema: number; createdAt: string; tables: Table[] }
export class BackupError extends Error {}
const tables = (db: Db) => (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all() as {name:string}[]).map(t=>t.name);
const quote = (s: string) => `"${s.replaceAll('"','""')}"`;
const columns = (db: Db, name: string) => (db.pragma(`table_info(${quote(name)})`) as {name:string}[]).map(c=>c.name);
const passwordCheck = (password: string) => {
  if (typeof password!=='string' || password.length<12 || password.length>1024) throw new BackupError('Use a backup password of 12–1024 characters.');
};
const derive = (password: string,salt: Buffer) => new Promise<Buffer>((resolve,reject)=>scrypt(password,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024},(e,key)=>e?reject(e):resolve(key)));

function snapshot(db: Db): Snapshot {
  return db.transaction(():Snapshot=>({format:FORMAT,schema:db.pragma('user_version',{simple:true}) as number,createdAt:new Date().toISOString(),tables:tables(db).map(name=>({name,columns:columns(db,name),rows:db.prepare(`SELECT * FROM ${quote(name)}`).raw().all() as Value[][]}))}))();
}

/** The key a password makes. Automatic backups keep this instead of the password. */
export interface BackupKey { salt: Buffer; key: Buffer }
export async function makeBackupKey(password: string): Promise<BackupKey> {
  passwordCheck(password);
  const salt=randomBytes(16);
  return {salt,key:await derive(password,salt)};
}

async function encrypt(data: Snapshot,secret: string|BackupKey): Promise<string> {
  const plain=Buffer.from(JSON.stringify(data));
  if(plain.length>12*1024*1024) throw new BackupError('This ledger exceeds the 12 MB portable backup limit.');
  const iv=randomBytes(12),{salt,key}=typeof secret==='string'?await makeBackupKey(secret):secret;
  try {
    const cipher=createCipheriv('aes-256-gcm',key,iv,{authTagLength:16});cipher.setAAD(AAD);
    const ciphertext=Buffer.concat([cipher.update(plain),cipher.final()]);
    return JSON.stringify({format:FORMAT,salt:salt.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:ciphertext.toString('base64')});
  }finally{if(typeof secret==='string')key.fill(0);plain.fill(0);}
}

function bytes(value: unknown,length?: number): Buffer {
  if(typeof value!=='string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new BackupError('Invalid backup encoding.');
  const b=Buffer.from(value,'base64');
  if(length!==undefined && b.length!==length) throw new BackupError('Invalid backup header.');
  return b;
}
async function decrypt(content: string,password: string): Promise<Snapshot> {
  passwordCheck(password);
  if(typeof content!=='string' || Buffer.byteLength(content)>MAX_BACKUP_BYTES) throw new BackupError('Backup file is too large.');
  let envelope;
  try{envelope=JSON.parse(content);}catch{throw new BackupError('Not a Keel backup file.');}
  if(!envelope || envelope.format!==FORMAT) throw new BackupError('Unsupported backup format.');
  const salt=bytes(envelope.salt,16),iv=bytes(envelope.iv,12),tag=bytes(envelope.tag,16),ciphertext=bytes(envelope.data);
  const key=await derive(password,salt);
  let plain: Buffer|undefined;
  try {
    const decipher=createDecipheriv('aes-256-gcm',key,iv,{authTagLength:16});decipher.setAAD(AAD);decipher.setAuthTag(tag);
    plain=Buffer.concat([decipher.update(ciphertext),decipher.final()]);
    return JSON.parse(plain.toString('utf8')) as Snapshot;
  }catch{throw new BackupError('Cannot unlock backup: wrong password or damaged file.');}
  finally{key.fill(0);plain?.fill(0);}
}

function validateHeader(data: Snapshot): void {
  if(!data || data.format!==FORMAT || !Number.isInteger(data.schema) || data.schema<1) throw new BackupError('Invalid backup schema version.');
  if(data.schema>SCHEMA_VERSION) throw new BackupError(`This backup was made by a newer version of Keel (database v${data.schema}, this build uses v${SCHEMA_VERSION}). Update Keel, then restore it.`);
  if(typeof data.createdAt!=='string' || !Number.isFinite(Date.parse(data.createdAt))) throw new BackupError('Invalid backup date.');
}
/** Allows exactly the tables and columns of `db`, an empty database at the backup's own schema version. */
function validate(data: Snapshot,db: Db): void {
  const expected=tables(db);
  if(!Array.isArray(data.tables) || data.tables.length!==expected.length || new Set(data.tables.map(t=>t.name)).size!==expected.length) throw new BackupError('Backup has missing or repeated tables.');
  for(const t of data.tables) {
    if(!expected.includes(t.name) || JSON.stringify(t.columns)!==JSON.stringify(columns(db,t.name)) || !Array.isArray(t.rows)) throw new BackupError('Backup does not match its schema version.');
    for(const row of t.rows) if(!Array.isArray(row) || row.length!==t.columns.length || row.some(v=>v!==null && typeof v!=='string' && !(typeof v==='number' && Number.isFinite(v)))) throw new BackupError('Invalid backup record.');
  }
}
function replace(db: Db,data: Snapshot): void {
  db.transaction(()=>{
    db.pragma('defer_foreign_keys=ON');
    for(const name of tables(db).reverse()) db.prepare(`DELETE FROM ${quote(name)}`).run();
    // Use schema order, not the order supplied by the file. Self references are deferred until commit.
    for(const name of tables(db)) {
      const t=data.tables.find(t=>t.name===name)!;
      const insert=db.prepare(`INSERT INTO ${quote(name)} (${t.columns.map(quote).join(',')}) VALUES (${t.columns.map(()=>'?').join(',')})`);
      for(const row of t.rows) insert.run(...row);
    }
    if((db.pragma('foreign_key_check') as unknown[]).length) throw new BackupError('Backup contains broken record references.');
  })();
}
/** Checks the backup in an isolated database at its own version, then returns its tables upgraded to this build's. */
async function verified(content: string,password: string): Promise<Snapshot> {
  const data=await decrypt(content,password);
  validateHeader(data);
  const test=new Database(':memory:');
  try {
    test.pragma('foreign_keys=ON');
    migrate(test,data.schema);
    validate(data,test);
    replace(test,data); // also clears rows the migrations seeded, so they cannot collide with the backup's
    migrate(test);
    return {...data,tables:snapshot(test).tables};
  }
  catch(e){if(e instanceof BackupError) throw e;throw new BackupError('Backup records failed validation; no data was changed.');}
  finally{test.close();}
}
export const backupDigest = (content: string) => createHash('sha256').update(content).digest('hex');
export async function createBackup(db: Db,secret: string|BackupKey) {
  const content=await encrypt(snapshot(db),secret);
  return {filename:`keel-${new Date().toISOString().replace(/[:.]/g,'-')}.keel-backup`,content};
}
export async function previewBackup(content: string,password: string) {
  const data=await verified(content,password);
  return {createdAt:data.createdAt,schema:data.schema,digest:backupDigest(content),counts:Object.fromEntries(data.tables.map(t=>[t.name,t.rows.length]))};
}
export async function restoreBackup(db: Db,content: string,password: string,digest: string, directory=join(dataDir(),'backups')) {
  if(digest!==backupDigest(content)) throw new BackupError('The file changed after preview. Preview it again.');
  const data=await verified(content,password);
  // Always preserve what will be replaced; the same recovery password opens this safety copy.
  const before=snapshot(db);
  const safety={filename:`keel-${new Date().toISOString().replace(/[:.]/g,'-')}.keel-backup`,content:await encrypt(before,password)};
  mkdirSync(directory,{recursive:true,mode:0o700});
  const safetyPath=join(directory,`before-restore-${randomBytes(4).toString('hex')}-${safety.filename}`);
  writeFileSync(safetyPath,safety.content,{flag:'wx',mode:0o600});
  db.transaction(()=>{
    if(JSON.stringify(snapshot(db).tables)!==JSON.stringify(before.tables)) throw new BackupError('Your ledger changed while preparing recovery. No records were replaced; preview and try again.');
    replace(db,data);
  }).immediate();
  return {ok:true,safetyPath};
}

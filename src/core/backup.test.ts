import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import {migrate,openDb,SCHEMA_VERSION} from './db.ts';
import {createAccount,importRows} from './ledger.ts';
import {backupDigest,createBackup,previewBackup,restoreBackup} from './backup.ts';
import {saveGoal,listGoals} from './goals.ts';
const password='test recovery phrase, twelve words not required';
test('portable backup restores all records on a fresh database and keeps a recoverable safety copy',async()=>{
 const source=openDb({path:':memory:'}),target=openDb({path:':memory:'}),dir=mkdtempSync(join(tmpdir(),'keel-backup-'));
 try{
  const id=createAccount(source,{name:'Source bank',currency:'EUR',kind:'bank'});
  source.prepare("UPDATE accounts SET balance_minor=100000,balance_currency='EUR' WHERE id=?").run(id);
  importRows(source,id,[{date:'2026-11-01',amount:100000,currency:'EUR',counterparty:'private salary',description:''}]);
  saveGoal(source,{accountId:id,name:'Emergency fund',target:200000,reserved:50000,confirmedOn:'2026-11-01',note:''});
  source.prepare("INSERT INTO settings VALUES('test-secret','private-credential')").run();
  const backup=await createBackup(source,password);
  assert.ok(!backup.content.includes('private'));assert.ok(!backup.content.includes('Source bank'));
  const preview=await previewBackup(backup.content,password);
  assert.equal(preview.counts.goals,1);assert.equal(preview.counts.transactions,1);
  createAccount(target,{name:'Replaced bank',currency:'DKK',kind:'bank'});
  const result=await restoreBackup(target,backup.content,password,preview.digest,dir);
  assert.equal(listGoals(target)[0]!.reserved,50000);
  assert.equal((target.prepare("SELECT value FROM settings WHERE key='test-secret'").get() as {value:string}).value,'private-credential');
  assert.equal((await previewBackup(readFileSync(result.safetyPath,'utf8'),password)).counts.accounts,1);
  const safety=readFileSync(result.safetyPath,'utf8');
  await restoreBackup(target,safety,password,(await previewBackup(safety,password)).digest,dir);
  assert.equal((target.prepare('SELECT name FROM accounts').get() as {name:string}).name,'Replaced bank');
 }finally{source.close();target.close();rmSync(dir,{recursive:true,force:true});}
});
test('wrong passwords, tampering and changed preview cannot change the ledger',async()=>{
 const db=openDb({path:':memory:'});try{
  createAccount(db,{name:'Keep me',currency:'EUR',kind:'bank'});
  const backup=await createBackup(db,password);
  await assert.rejects(()=>previewBackup(backup.content,'wrong password longer than twelve'),/Cannot unlock/);
  const changed=JSON.parse(backup.content);changed.data=(changed.data[0]==='A'?'B':'A')+changed.data.slice(1);
  await assert.rejects(()=>previewBackup(JSON.stringify(changed),password),/Cannot unlock/);
  await assert.rejects(()=>restoreBackup(db,backup.content,password,'not-the-preview'),/changed after preview/);
  assert.equal((db.prepare('SELECT count(*) AS n FROM accounts').get() as {n:number}).n,1);
 }finally{db.close();}
});

test('a copy is kept before a schema upgrade, and only the newest three', async () => {
  const { mkdtempSync, readdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const Database = (await import('better-sqlite3-multiple-ciphers')).default;
  const { backupBeforeUpgrade } = await import('./db.ts');
  const dir = mkdtempSync(join(tmpdir(), 'keel-upgrade-'));
  const path = join(dir, 'keel.db');
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.exec("CREATE TABLE t (x); INSERT INTO t VALUES ('kept')");
  const files = [];
  for (let i = 0; i < 5; i++) { files.push(backupBeforeUpgrade(db, path, 1, 2)); await new Promise((r) => setTimeout(r, 5)); }
  db.close();
  const left = readdirSync(join(dir, 'backups'));
  assert.equal(left.length, 3);
  assert.deepEqual(left.sort(), files.slice(2).map((f) => f.split('/').at(-1)).sort());
  const copy = new Database(join(dir, 'backups', left[0]!), { readonly: true });
  assert.deepEqual(copy.prepare('SELECT x FROM t').get(), { x: 'kept' }); // complete, although the change sat in the WAL
  copy.close();
});

/** A database as an earlier Keel left it. v12 is the first version that could make backups. */
function oldDb(version=12) {
 const db=new Database(':memory:');
 migrate(db,version);
 return db;
}
test('a backup from an older version is upgraded and restored with its records intact',async()=>{
 const source=oldDb(),target=openDb({path:':memory:'}),dir=mkdtempSync(join(tmpdir(),'keel-backup-'));
 try{
  // Seeded rows the user changed, and a category a later migration also adds: the backup's rows must win.
  source.exec(`UPDATE categories SET name='Food' WHERE name='Groceries';
   DELETE FROM categories WHERE name='Travel';
   INSERT INTO categories(id,name,kind) VALUES(90,'Leisure','expense');
   INSERT INTO accounts(id,name,currency,kind) VALUES(7,'Old bank','EUR','bank');
   INSERT INTO transactions(id,account_id,booked_on,amount_minor,currency,counterparty,category_id,category_source,fingerprint)
    VALUES(5,7,'2026-11-01',-1250,'EUR','Cinema',90,'manual','f1');
   INSERT INTO goals(account_id,name,target_minor,reserved_minor,confirmed_on) VALUES(7,'Emergency fund',200000,50000,'2026-11-01');
   INSERT INTO market_values(asset,currency,value_minor,source) VALUES('BTC','EUR',12345,'parqet');
   INSERT INTO settings VALUES('ai_api_key','old-key')`);
  const categories=source.prepare('SELECT id,name,kind FROM categories ORDER BY id').all() as {name:string}[];
  const {content}=await createBackup(source,password);
  createAccount(target,{name:'Replaced bank',currency:'DKK',kind:'bank'});
  const preview=await previewBackup(content,password);
  assert.equal(preview.schema,12);assert.equal(preview.createdAt.slice(0,10),new Date().toISOString().slice(0,10));
  assert.equal(preview.counts.transactions,1);
  const {safetyPath}=await restoreBackup(target,content,password,preview.digest,dir);
  assert.deepEqual(target.prepare('SELECT id,name FROM accounts').all(),[{id:7,name:'Old bank'}]);
  assert.deepEqual(target.prepare('SELECT id,account_id,amount_minor,counterparty,category_id FROM transactions').all(),[{id:5,account_id:7,amount_minor:-1250,counterparty:'Cinema',category_id:90}]);
  assert.equal(listGoals(target)[0]!.reserved,50000);
  assert.deepEqual(target.prepare('SELECT asset,value_minor,source FROM market_values').all(),[{asset:'BTC',value_minor:12345,source:'parqet'}]);
  const restored=target.prepare('SELECT id,name,kind FROM categories ORDER BY id').all() as {name:string}[];
  assert.deepEqual(restored.filter(c=>!['Insurance','Gifts'].includes(c.name)),categories);
  assert.equal(restored.length,categories.length+2); // later migrations ran too
  assert.deepEqual(target.prepare("SELECT key,value FROM settings").all(),[{key:'ai_key_anthropic',value:'old-key'}]);
  assert.equal(target.pragma('user_version',{simple:true}),SCHEMA_VERSION);
  assert.equal((await previewBackup(readFileSync(safetyPath,'utf8'),password)).counts.accounts,1);
 }finally{source.close();target.close();rmSync(dir,{recursive:true,force:true});}
});
test('newer, tampered and malformed older backups are refused and change nothing',async()=>{
 const target=openDb({path:':memory:'});
 const refused=async(content:string,message:RegExp)=>{
  await assert.rejects(()=>previewBackup(content,password),message);
  await assert.rejects(()=>restoreBackup(target,content,password,backupDigest(content),'/nonexistent'),message);
  assert.deepEqual(target.prepare('SELECT name FROM accounts').all(),[{name:'Keep me'}]);
 };
 const backupOf=async(sql:string,version=12)=>{const db=oldDb(version);try{db.pragma('foreign_keys=OFF');db.exec(sql);return (await createBackup(db,password)).content;}finally{db.close();}};
 try{
  createAccount(target,{name:'Keep me',currency:'EUR',kind:'bank'});
  await refused(await backupOf(`PRAGMA user_version=${SCHEMA_VERSION+1}`,SCHEMA_VERSION),/newer version of Keel.*Update Keel/);
  await refused(await backupOf('PRAGMA user_version=0'),/Invalid backup schema version/);
  await refused(await backupOf('ALTER TABLE accounts ADD COLUMN extra TEXT'),/does not match/);
  await refused(await backupOf('CREATE TABLE extra (x)'),/missing or repeated tables/);
  await refused(await backupOf("INSERT INTO goals(account_id,name,target_minor,reserved_minor,confirmed_on) VALUES(99,'Orphan',1,0,'2026-11-01')"),/broken record references|failed validation/);
  const changed=JSON.parse(await backupOf(''));changed.data=(changed.data[0]==='A'?'B':'A')+changed.data.slice(1);
  await refused(JSON.stringify(changed),/Cannot unlock/);
 }finally{target.close();}
});

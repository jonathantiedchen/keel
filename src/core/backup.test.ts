import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDb} from './db.ts';
import {createAccount,importRows} from './ledger.ts';
import {createBackup,previewBackup,restoreBackup} from './backup.ts';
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

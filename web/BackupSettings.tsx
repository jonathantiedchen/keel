import {useEffect,useState,type FormEvent} from 'react';
import type {AutoBackupStatus} from '../src/core/autobackup.ts';
import {api} from './api.ts';
import { Fold, SetRow } from './ui.tsx';
import { dateTime } from './dates.ts';
type Preview={createdAt:string;schema:number;digest:string;counts:Record<string,number>};
/** Backups on a schedule. Switching them on makes the first one at once, so a wrong folder shows right away. */
function AutoBackup() {
 const [s,setS]=useState<AutoBackupStatus|null>(null),[every,setEvery]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const show=(r:AutoBackupStatus)=>{setS(r);setEvery(r.every);};
 useEffect(()=>{void api<AutoBackupStatus>('/api/backups/auto').then(show).catch(e=>setError((e as Error).message));},[]);
 if(!s)return error?<p className="error" role="alert">{error}</p>:null;
 const save=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const form=e.currentTarget,f=new FormData(form),password=String(f.get('auto-password')??'');setError('');setNotice('');
  if(password!==String(f.get('auto-repeat')??'')){setError('The backup passwords do not match.');return;}
  setBusy(true);
  try{
   const r=await api<AutoBackupStatus>('/api/backups/auto',{method:'PUT',body:{every,dir:String(f.get('dir')??''),password}});
   show(r);for(const n of ['auto-password','auto-repeat']){const i=form.elements.namedItem(n);if(i instanceof HTMLInputElement)i.value='';}
   setNotice(r.every?`Saved, and a backup is now in ${r.dir}.`:'Automatic backups are off. The files made so far stay where they are.');
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 return <form className="backup-form" onSubmit={e=>void save(e)}>
  {error&&<p className="error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  <fieldset disabled={busy}>
   <SetRow title="Automatic backups" text={s.every?`Last backup ${s.last?dateTime(s.last):'not made yet'}.`:'To a folder you choose, as long as Keel runs.'}><select value={every} onChange={e=>setEvery(Number(e.target.value))}><option value={0}>Off</option><option value={1}>Every day</option><option value={7}>Every week</option></select></SetRow>
   {every>0&&<>
    <label className="backup-dir">Folder<input name="dir" defaultValue={s.dir} required maxLength={1000} placeholder="/Volumes/My drive/Keel backups" spellCheck={false} autoComplete="off"/></label>
    <label>{s.every?'New password (optional)':'Backup password'}<input name="auto-password" type="password" minLength={12} maxLength={1024} required={!s.every} autoComplete="new-password"/></label>
    <label>Repeat password<input name="auto-repeat" type="password" minLength={12} maxLength={1024} required={!s.every} autoComplete="new-password"/></label>
   </>}
   {(every>0||s.every>0)&&<button className="primary">{busy?'Working…':every?'Save and back up now':'Switch off'}</button>}
  </fieldset>
  {s.error&&s.every>0&&<p className="small neg">The latest try failed: {s.error}</p>}
  {every>0&&<p className="muted small">Choose a folder on another drive or one that is synced elsewhere, so it survives if this computer does not. Keel cannot recover the password, so write it down. It keeps the last seven backups and one for each of the last twelve months.{s.every>0&&' Files made before a password change still open with the old one.'}</p>}
 </form>;
}
export function BackupSettings() {
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [content,setContent]=useState(''),[password,setPassword]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[confirm,setConfirm]=useState('');
 const [download,setDownload]=useState<{url:string;filename:string}|null>(null);
 useEffect(()=>()=>{if(download)URL.revokeObjectURL(download.url);},[download]);
 const exportBackup=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const form=e.currentTarget,f=new FormData(form);setError('');setNotice('');
  if(f.get('password')!==f.get('repeat')){setError('The backup passwords do not match.');return;}
  setBusy(true);
  try{
   const b=await api<{filename:string;content:string}>('/api/backups',{body:{password:f.get('password')}});
   setDownload({url:URL.createObjectURL(new Blob([b.content],{type:'application/json'})),filename:b.filename});
   form.reset();setNotice('Encrypted backup ready. Save the file below and keep its password somewhere you can access if this computer is lost.');
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 const inspect=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();setBusy(true);setError('');setPreview(null);setConfirm('');try{setPreview(await api<Preview>('/api/backups/preview',{body:{content,password}}));}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 const restore=async()=>{
  if(!preview)return;setBusy(true);setError('');
  try{const r=await api<{safetyPath:string}>('/api/backups/restore',{body:{content,password,digest:preview.digest,confirm}});setPassword('');setContent('');setPreview(null);setConfirm('');setNotice(`Restored successfully. Your previous data is saved at ${r.safetyPath}, protected with the same backup password. Reload Keel to refresh all views.`);}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 return <section className="settings">
  <div className="card-head"><div><h2>Backups</h2><p>A password-protected copy of everything in Keel, connections included. It opens on any computer with Keel, without this keychain.</p></div></div>
  <AutoBackup/>
  {error&&<p className="error" role="alert">{error}</p>}{notice&&<p role="status">{notice}{notice.startsWith('Restored successfully')&&<> <button onClick={()=>window.location.reload()}>Reload Keel</button></>}</p>}
  {download&&<p><a href={download.url} download={download.filename}>Save encrypted backup file</a></p>}
  <Fold title="Back up now" text="One file to save wherever you like."><form className="backup-form" onSubmit={e=>void exportBackup(e)}><fieldset disabled={busy}>
   <label>Backup password<input name="password" type="password" minLength={12} maxLength={1024} required autoComplete="new-password"/></label>
   <label>Repeat password<input name="repeat" type="password" minLength={12} required autoComplete="new-password"/></label>
   <button className="primary">{busy?'Working…':'Create encrypted backup'}</button>
  </fieldset></form></Fold>
  <Fold title="Restore a backup" text="Replaces what is in Keel now with a backup.">
   <p>Restoring replaces this installation&apos;s records. Preview first. Keel saves a recovery copy of the current data before replacing it.</p>
   <form className="backup-form" onSubmit={e=>void inspect(e)}><fieldset disabled={busy}>
    <label>Backup file<input type="file" accept=".keel-backup,application/json" required onChange={e=>{setPreview(null);setConfirm('');setContent('');setError('');const f=e.target.files?.[0];if(!f)return;if(f.size>18*1024*1024){setError('Choose a backup smaller than 18 MB.');return;}void f.text().then(setContent).catch(()=>setError('Could not read this file.'));}}/></label>
    <label>Recovery password<input type="password" value={password} onChange={e=>{setPassword(e.target.value);setPreview(null);setConfirm('');}} minLength={12} maxLength={1024} autoComplete="off" required/></label>
    <button disabled={!content}>Preview backup</button>
   </fieldset></form>
   {preview&&<div className="backup-preview"><h3>Ready to restore</h3><p>Created {dateTime(preview.createdAt)}</p><p>{preview.counts.accounts??0} accounts · {preview.counts.transactions??0} transactions · {preview.counts.trades??0} trades · {preview.counts.goals??0} goals</p>
    <label>Type REPLACE to confirm<input value={confirm} onChange={e=>setConfirm(e.target.value)} disabled={busy} autoComplete="off"/></label>
    <button disabled={busy||confirm!=='REPLACE'} onClick={()=>void restore()}>Restore this backup</button>
   </div>}
  </Fold>
 </section>;
}

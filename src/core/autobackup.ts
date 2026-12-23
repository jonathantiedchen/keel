// Backups on a schedule, into a folder the person chose. Each is a normal password-protected backup file. Keel keeps the key made
// from the password, inside its encrypted database, not the password itself.
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import { BackupError, createBackup, makeBackupKey } from './backup.ts';
import type { Db } from './db.ts';

const SETTING = 'auto_backup', DAY = 86_400_000, RETRY = 3_600_000;
interface Config {
  every: 1 | 7; dir: string;
  id: string; // in every file name, so two Keels can share a folder and each cleans up only its own files
  salt: string; key: string; // base64
  last: string | null; tried: string | null; error: string;
}
export interface AutoBackupStatus { every: 0 | 1 | 7; dir: string; last: string | null; error: string }
export const autoBackupSchema = z.object({
  every: z.union([z.literal(0), z.literal(1), z.literal(7)]), dir: z.string().trim().max(1000).default(''), password: z.string().max(1024).default(''),
});

function read(db: Db): Config | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(SETTING) as { value: string } | undefined;
  return row ? JSON.parse(row.value) as Config : null;
}
const write = (db: Db, c: Config) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(SETTING, JSON.stringify(c));

/** What the page may know: never the key. */
export function autoBackupStatus(db: Db): AutoBackupStatus {
  const c = read(db);
  return { every: c?.every ?? 0, dir: c?.dir ?? '', last: c?.last ?? null, error: c?.error ?? '' };
}

function reason(e: unknown, dir: string): string {
  const code = (e as NodeJS.ErrnoException).code;
  if (e instanceof BackupError) return e.message;
  if (code === 'ENOENT' || code === 'ENOTDIR') return `The folder ${dir} is not there. If it is on another drive, connect it.`;
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return `Keel may not write to ${dir}.${process.platform === 'darwin' ? ' Allow it in System Settings, Privacy & Security, Files & Folders, or choose another folder.' : ''}`;
  if (code === 'ENOSPC') return `There is no space left for a backup in ${dir}.`;
  return `The backup in ${dir} failed: ${(e as Error).message}`;
}

/** Of one Keel's files, newest first, the ones to delete: all but the newest seven and the newest of each of the last twelve months. */
export function outdated(files: string[]): string[] {
  const months = new Set<string>();
  return [...files].sort().reverse().filter((f, i) => {
    const month = /-(\d{4}-\d{2})-\d{2}T/.exec(f)![1]!, first = !months.has(month);
    months.add(month);
    return i >= 7 && !(first && months.size <= 12);
  });
}

async function save(db: Db, c: Config, now: number): Promise<void> {
  const { content } = await createBackup(db, { salt: Buffer.from(c.salt, 'base64'), key: Buffer.from(c.key, 'base64') });
  const prefix = `keel-auto-${c.id}-`, path = join(c.dir, `${prefix}${new Date(now).toISOString().replace(/[:.]/g, '-')}.keel-backup`), part = `${path}.part`;
  try { // under another name until it is complete, so a file with the right name is always a whole backup
    await writeFile(part, content, { flag: 'wx', mode: 0o600, flush: true });
    if (await readFile(part, 'utf8') !== content) throw new BackupError(`The backup in ${c.dir} did not read back as written. Check the drive.`);
    await rename(part, path);
  } catch (e) { await rm(part, { force: true }).catch(() => {}); throw e; }
  const mine = (await readdir(c.dir)).filter((f) => f.startsWith(prefix) && /^\d{4}-\d{2}-\d{2}T[\dZ-]+\.keel-backup$/.test(f.slice(prefix.length)));
  for (const f of outdated(mine)) await rm(join(c.dir, f)).catch((e: Error) => console.error('Deleting an old backup failed:', e.message)); // the new one is safe: try again next time
}

/** Switches automatic backups on or off. Switching on makes the first one right away, and saves nothing when that fails. */
export async function setAutoBackup(db: Db, input: z.output<typeof autoBackupSchema>, now = Date.now()): Promise<AutoBackupStatus> {
  const old = read(db);
  if (input.every === 0) { db.prepare('DELETE FROM settings WHERE key = ?').run(SETTING); return autoBackupStatus(db); } // the files stay
  const typed = input.dir.replace(/^~(?=$|[/\\])/, homedir());
  if (!isAbsolute(typed)) throw new BackupError('Enter the full path of a folder, such as ~/Documents/Keel backups.');
  if (!input.password && !old) throw new BackupError('Choose a password for the backups.');
  const secret = input.password ? await makeBackupKey(input.password) : null;
  const c: Config = {
    every: input.every, dir: resolve(typed), id: old?.id ?? randomBytes(4).toString('hex'),
    salt: secret?.salt.toString('base64') ?? old!.salt, key: secret?.key.toString('base64') ?? old!.key,
    last: new Date(now).toISOString(), tried: new Date(now).toISOString(), error: '',
  };
  try { await mkdir(c.dir, { recursive: true }); await save(db, c, now); } catch (e) { throw new BackupError(reason(e, c.dir)); }
  write(db, c);
  return autoBackupStatus(db);
}

let running = false;
/** Makes a backup when one is due. After a failure it tries again every hour. The folder is not created here: a missing one means a drive is not connected. */
export async function autoBackupIfDue(db: Db, now = Date.now()): Promise<boolean> {
  const c = read(db), since = (at: string | null) => (at ? now - Date.parse(at) : Infinity);
  if (running || !c || since(c.last) < c.every * DAY || (c.error && since(c.tried) < RETRY)) return false;
  running = true;
  let error = '';
  try { await save(db, c, now); } catch (e) { error = reason(e, c.dir); } finally { running = false; }
  const at = new Date(now).toISOString(), current = read(db);
  if (current && current.key === c.key && current.dir === c.dir) write(db, { ...current, tried: at, error, last: error ? current.last : at }); // not when it was changed or switched off meanwhile
  return !error;
}

# Backups

A backup is one file, locked with a password you choose. It has everything in it, including the keys to your connections, and it
opens on another computer without the old keychain. Without a backup, a lost keychain means lost data.

## Make a backup

1. Open **Settings** → *Backup and restore*.
2. Enter a password of at least 12 characters, twice. Keel does not save it and cannot recover it, so keep it somewhere you can
   reach without this computer.
3. Click **Create encrypted backup**, then **Save encrypted backup file**. The first click alone saves nothing.
4. Keep the `.keel-backup` file somewhere other than this computer.

Make a new one every few weeks and after you connect something new, or let Keel do it.

## Automatic backups

1. Open **Settings** → *Backup and restore* and set *Automatic backups* to every day or every week.
2. Enter the full path of a folder. Best is another drive, or a folder that is synced elsewhere. `~` stands for your own folder.
3. Enter a password of at least 12 characters, twice, and write it down. Keel cannot recover it.
4. Click **Save and back up now**. The first backup is made at once, so you see right away if the folder works. macOS may ask
   whether Keel's program, *node*, may use the folder.

Backups are made while Keel runs. A missed one is made the next time it does. Keel keeps the last seven, and one for each of the
last twelve months. It deletes only its own older automatic backups in that folder.

If a backup fails, for example because the drive is not connected, Keel tries again every hour and tells you under *Needs you* on
Overview. It keeps a key made from your password, inside its encrypted database, but never the password itself. An automatic
backup is [restored](#restore) like any other.

## Restore

1. Install the same Keel version as the backup, or a newer one. A new computer is fine.
2. Open **Settings** → *Backup and restore*, choose the file and enter its password.
3. Click **Preview backup** and check the date and the counts.
4. Type `REPLACE`, then click **Restore this backup**. It replaces everything in this Keel and merges nothing.
5. Click **Reload Keel**.

A bank access that ran out in the meantime has to be [renewed](banks.md#renew-the-access). Restoring itself contacts nobody.

## Undo a restore

Before Keel replaces anything, it saves a safety copy in `~/.keel/backups/` and shows its exact path. The password **you used for
this restore** opens it. Restore that file the same way.

## If the keychain has lost the key

Keel says that the keychain has no key for the existing database. The old file cannot be opened, but don't delete it. Start Keel
with a new, empty folder and restore your backup there:

```bash
cd ~/.local/share/keel && KEEL_DATA_DIR="$HOME/.keel-recovered" KEEL_PORT=4320 npm start
```

Open `http://127.0.0.1:4320` and restore. To keep using that folder, run the install line with it:

```bash
curl -fsSL https://raw.githubusercontent.com/jonathantiedchen/keel/main/install.sh | KEEL_DATA_DIR="$HOME/.keel-recovered" bash
```

Use this longer line for every later update too. The normal one would point Keel back to `~/.keel`.

## Go back to an older version

Before an update changes the database, Keel puts a copy into `~/.keel/backups/` and keeps the last three. To go back:

1. [Stop Keel](install.md#start-stop-and-restart).
2. Move `keel.db`, and `keel.db-wal` and `keel.db-shm` if they are there, from `~/.keel` to another folder.
3. Copy the file from `backups/` to `~/.keel/keel.db`.
4. [Install the older version](install.md#a-certain-version).

These copies need the same keychain, so they are no replacement for a backup.

## Technical details

| | |
|---|---|
| Encryption | AES-256-GCM. The key is made from your password with scrypt and a random salt |
| Size | Up to 12 MB of data, 18 MB as a file |
| Versions | A newer Keel restores older backups, not the other way round |
| Checks | A wrong password, a changed file or broken records are refused before anything is replaced |
| Plain copies | None are written to disk |

# Backups

A backup is one file with everything in it, locked with your password. You need one: if this computer or its keychain is lost,
nothing else opens your data.

## Back up automatically

1. Open **Settings** → **Backup** and set *Automatic backups* to every day or every week.
2. Enter the full path of a folder, best on another drive or one that is synced elsewhere.
3. Choose a password of at least 12 characters and write it down. **Keel cannot recover it.**
4. Click **Save and back up now**.

Keel keeps the last seven, and one for each of the last twelve months. If one fails, *Needs you* on Overview says so.

## Back up by hand

On the same page, open *Back up now*, enter a password and click **Create encrypted backup**, then **Save encrypted backup file**. Only the second click
saves it. Keep the file somewhere other than this computer.

## Restore

1. Install Keel, in the same version as the backup or a newer one.
2. Open **Settings** → **Backup** → *Restore a backup*, choose the file and enter its password.
3. Click **Preview backup** and check the date.
4. Type `REPLACE` and click **Restore this backup**. It replaces everything in this Keel.
5. Click **Reload Keel**.

Wrong file? Keel saved a safety copy first and shows where. Restore it the same way, with the password you just used.

## If the keychain has lost the key

Don't delete the old file.

**The Mac app:** quit Keel, rename the folder `~/.keel` to `~/.keel-old`, open Keel again and restore your backup.

**The install line:** start Keel with a new folder, open `http://127.0.0.1:4320` and restore your backup:

```bash
cd ~/.local/share/keel && KEEL_DATA_DIR="$HOME/.keel-recovered" KEEL_PORT=4320 npm start
```

Then make this folder the normal one. Use this line for every later update too:

```bash
curl -fsSL https://raw.githubusercontent.com/jonathantiedchen/keel/main/install.sh | KEEL_DATA_DIR="$HOME/.keel-recovered" bash
```

## Go back to an older version

Keel keeps a copy from before each of the last three updates that changed the database. These copies need the same keychain.

1. [Stop Keel](update.md#restart-or-stop).
2. Move `keel.db`, `keel.db-wal` and `keel.db-shm` from `~/.keel` to another folder. The last two may not be there.
3. Copy the file from `~/.keel/backups/` to `~/.keel/keel.db`.
4. Install the older version. For the Mac app, download its `Keel.dmg` from the
   [releases](https://github.com/jonathantiedchen/keel/releases). With the install line, here for `v0.1.6`:

```bash
curl -fsSL https://raw.githubusercontent.com/jonathantiedchen/keel/main/install.sh | KEEL_VERSION=v0.1.6 bash
```

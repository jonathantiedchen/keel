# Goals, overview and recovery

Implemented 2026-11-21. Goals set aside money that is already in a bank account: the whole account, or a part of it you confirm yourself. They never create a bank transaction or increase net worth.

## Everyday use

- **Goals** shows, per bank account, the latest bank balance, what is reserved for goals and the cash left over (balance minus active goal allocations); it does not predict pending spending or upcoming bills. **Overview** stays the whole-finances view.
- **The whole account**: for a savings account. The goal always equals the bank balance, so there is nothing to update. An
  account can be one goal this way, with no other goals on it. Its pace comes from up to six months of bookings.
- **Part of the account**: for savings pots inside an account, or a split you keep in your head. Most banks do not share pot
  balances as ordinary bookings, so you enter the amount and update it when it changes.
- Both need an account whose balance Keel knows, which means a connected one.
- **Goals** lets you add a target, for part of an account update the current confirmed allocation and its date, inspect confirmation history, archive a goal (release its allocation), or reopen an archived goal.
- Goal amounts use the parent account's currency. New/increased reservations cannot exceed the known balance or overlap another active goal's reservation. A later bank-balance fall preserves the goals and exposes the over-allocation for correction.
- The opening amount records existing reserved money, not a new contribution.
- **Review → Data checks** distinguishes repeated content with different stable bank references from groups that need more evidence. Equal amount/date/description alone never deletes records.
- **Accounts → ⋯ next to a bank → Fetch full history** requests the bank's longest available history. A successful response does not establish that the bank supplied every historical transaction.

## Portable backup

1. Open **Settings → Backup and restore**.
2. Enter and repeat a password of at least 12 characters. Use a unique password you can recover independently of this computer.
3. Select **Create encrypted backup**, then **Save encrypted backup file**. Creation alone does not save a file.
4. Store the `.keel-backup` file off this machine and retain its password separately. Keel does not save or recover that password.

The file contains the ledger, source evidence, goals/history, rules, settings, valuations and bank/AI connection credentials. It is a portable logical snapshot, authenticated with AES-256-GCM and a random salt/nonce; a fixed-cost scrypt derivation produces the encryption key. Neither the original database encryption key nor the original keychain is needed to restore a normal user-created backup. The destination database remains encrypted using its own keychain key. See [Node crypto documentation](https://nodejs.org/download/release/v24.22.1/docs/api/crypto.html) for the underlying primitives.

Limits: snapshots up to 12 MB before encryption / 18 MB per backup file; a backup from an older Keel version restores in a newer one, which upgrades its records first. A backup from a newer version is refused: update Keel, then restore it. Backups are manual, not scheduled or synced to cloud storage.

## Restore or undo a restore

1. Install/start the same or a newer Keel version than the one that made the backup, including on a fresh machine with a new keychain.
2. Open **Settings → Restore a backup**, select the file and enter its password.
3. Choose **Preview backup**. Check its creation date and account/transaction/trade/goal counts.
4. Type `REPLACE`, then select **Restore this backup**. This replaces the installation's records rather than merging them.
5. Select **Reload Keel**. Bank consents or provider credentials may need reconnecting if they have expired; restore itself makes no bank or AI requests.

If the old database cannot open because its keychain key is lost, preserve the old files and start Keel with a new empty data directory, for example `KEEL_DATA_DIR="$HOME/.keel-recovered" npm start`. Then use the restore flow there. Keel creates a new encryption key for that destination; do not delete the old database while investigating recovery.

Before replacing anything, Keel writes an encrypted safety copy under the data directory's `backups/` folder. The success message gives its exact path. **The same password used for this restore opens the safety copy.** To undo, restore that copy using the same preview flow.

Wrong passwords, modified ciphertext, a newer or mismatched schema, broken references and invalid rows are rejected before replacing data. Replacement runs in a single SQLite transaction. Simultaneous API mutations are refused, and a database change during preparation aborts restoration. No plaintext export is written to disk.

## Open

Monthly goal projections, automatic goal data, reviewed account merges, and scheduled/off-device backups.

# Privacy and security

Keel runs on your own computer. There is no Keel account, no Keel server and no tracking. The people who make Keel receive none
of your data. This page has the technical side; [Privacy](../PRIVACY.md) is the formal one.

## Where your data is

| Place | What is in it |
|---|---|
| `~/.keel/keel.db` | Everything: accounts, bookings, holdings, goals, settings, chats and the keys to the services you connect. Encrypted |
| `~/.keel/backups/` | Copies from before updates and before a restore. Encrypted |
| A folder you choose | Automatic backups, if you switch them on. Encrypted with your password |
| `~/.keel/keel.log` | Starts and technical errors, on a Mac. Not encrypted |
| `~/.local/share/keel` | The program itself. Safe to delete and install again |
| Keychain, `keel` | The key that opens `keel.db`. Without it or a backup, the file stays closed |

## What leaves your computer

Keel calls each service directly, and only the ones you use. They also see your internet address, like every website you visit.

| Service | When | What it gets |
|---|---|---|
| Enable Banking | connecting and syncing banks | your email for the guided setup, whose sign-in runs on Google Firebase, then requests for your accounts. Your bank data passes through it |
| Parqet, or your broker or exchange | connecting and syncing | your key or sign-in, to read your holdings |
| mempool.space, publicnode.com | syncing a Bitcoin or Ethereum wallet | the addresses you entered |
| Coinbase | syncing exchanges or wallets | which coins you hold |
| xaus.com | updating metal prices | the currencies you use for them |
| European Central Bank | syncing or importing other currencies than the euro | those currencies, and how far back your records go |
| Danmarks Statistik | estimating a Danish home | its region and type |
| Your AI provider | using an AI feature | [what each feature sends](ai.md#what-is-sent) |

Price services never get amounts. Installing and updating downloads Keel from GitHub and its building blocks from npm.

## The encrypted file

`keel.db` is an SQLite database in SQLCipher format. Its key is 256 random bits, made on your computer and kept in the keychain.
Keel never writes it to disk. Bank, broker and AI keys are stored inside the same encrypted file.

## The local server

- It listens on `127.0.0.1` only, so other devices in your network cannot reach it.
- It answers only requests addressed to `127.0.0.1` or `localhost`. That stops a website from reaching it through a trick with
  domain names.
- Every request for data needs a token that is new at each start and that only Keel's own page can read.
- The page may load nothing from other addresses and cannot be shown inside another site.

## What it cannot protect against

A program that already runs under your own user account can ask the keychain and read what you can. Keel has no password of its
own, so lock your computer when you leave it.

This is also why you should not put Keel on a server or open its port to others: it has no sign-in, and expects that only
you can reach it.

## Delete your data

1. Under **Settings** → **Accounts**, remove each connection. For a bank, Keel also asks Enable Banking to end the access.
2. [Remove Keel](install.md#remove-keel).
3. Delete the folder `~/.keel`, the entries named `keel` in your keychain, and the backups you made.
4. At Enable Banking, Parqet or an exchange, delete the application, integration or key you created.

## Report a problem

[Report it privately](https://github.com/jonathantiedchen/keel/security/advisories/new), not in a public issue.

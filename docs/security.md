# Privacy and security

Your data stays on your computer, in one encrypted file. There is no Keel account, no Keel server and no tracking.
[Privacy](../PRIVACY.md) is the formal version.

<!-- figure: system -->

## What leaves your computer

Only what a service you use needs, and a daily look for a new version:

| Service | What it gets |
|---|---|
| Enable Banking | Your email for the setup, whose sign-in runs on Google Firebase. Your bank data passes through it |
| Parqet, your broker or exchange | Your key or sign-in, to read your holdings |
| mempool.space, publicnode.com | The wallet addresses you entered |
| Coinbase | Which coins you hold, for their price |
| xaus.com | The currencies you use for metals |
| GitHub | A daily question for the latest version number, unless you switch it off. Nothing about you or your money |
| FundFacts | The ISIN of a fund Keely looks up after your *Yes*, or the words it searches a fund with, and your key |
| European Central Bank | Your other currencies, and how far back your records go |
| Danmarks Statistik | Region and type of a Danish home |
| Your AI provider | [What each feature sends](ai.md#what-is-sent), and Keely's web searches, unless you switch them off |

Price services never get your amounts. Every service sees your internet address, like any website you visit.

## How it is protected

- The file is encrypted, and its key is in your computer's keychain.
- Keel answers only to your own computer, not to other devices in your network.
- The keys to your banks and brokers are in the same encrypted file.

## What it cannot protect against

- **Someone at your unlocked computer.** Keel has no password of its own, so lock your screen.
- **A harmful program under your user account.** It can read what you can.
- **The internet.** Never put Keel on a server or open its port to others, because it has no sign-in.

## Where your data is

| Place | What is in it |
|---|---|
| `~/.keel/keel.db` | Everything, encrypted |
| `~/.keel/backups/` | Copies from before updates and restores, encrypted |
| `~/.keel/keel.log` | Starts and technical errors, on a Mac. Not encrypted |

## Delete your data

1. Under **Settings** → **Accounts**, remove each connection.
2. [Remove Keel](update.md#remove-keel).
3. Delete the folder `~/.keel`, the entries named `keel` in your keychain, and your backups.
4. Delete the application, integration or keys you created at Enable Banking, Parqet or an exchange.

## Report a problem

[Report it privately](https://github.com/jonathantiedchen/keel/security/advisories/new), not in a public issue.

# Security

## Report a problem

Please report security problems privately: on GitHub, open the **Security** tab and choose
[**Report a vulnerability**](https://github.com/jonathantiedchen/keel/security/advisories/new). Do not open a public issue.

Say what you did, what happened, and which version you used (at the bottom of **Settings**) or which commit. Never include real bank data, keys or your
`keel.db`; made-up data is enough.

Keel is maintained by one person in their spare time. You can expect a first answer within about a week. Fixes go into
the newest version only, and the published advisory names you if you like.

## What counts

Keel holds bank data and keys on your own computer. Especially welcome are reports about ways to:

- read or change the ledger from a website, another device on the network, or another user account on the computer
- get keys or tokens out of Keel, its logs, its backups or its error messages
- make bank data, file imports or AI answers run code or change the ledger without your confirmation
- send data somewhere the README does not mention

Not covered: programs already running under your own user account or as administrator (they can ask your keychain and
read what you can), and problems in Enable Banking, Parqet or other services (please tell them directly).

How Keel protects your data is described in the [README](README.md).

# Contributing

Thank you for helping. Keel is maintained by one person in their spare time, so an answer can take a while.

## Never post real data

Issues, pull requests and their history are public, and stay readable after you edit them. Use made-up names, amounts and
account numbers in texts, pictures, tests and commits. Never attach your `keel.db`, a backup, a bank export or a key.

## Report a mistake or suggest something

[Open an issue](https://github.com/jonathantiedchen/keel/issues/new/choose). It also helps to know which banks, brokers and
CSV files work. Security problems go [here, privately](SECURITY.md). Without a GitHub account, write to
[hello@keel-finance.app](mailto:hello@keel-finance.app).

## Change something

For anything bigger than a small fix, open an issue first, so you do not build something that does not fit.

1. Fork and clone the repository, then run `npm install`. You need Node.js 24 or newer.
2. Work on test data, not on your own. `npm run dev` opens your real data unless you choose another folder:

   ```bash
   KEEL_DATA_DIR=~/keel-test KEEL_PORT=4320 npm run dev
   ```

   `npm run demo` shows sample data and stores nothing. The folders are explained in the [README](README.md#development).
3. Add a test for new logic. Before you open the pull request, run `npm run typecheck`, `npm test` and `npm run build`.
4. In the pull request, say what changes for the person using Keel, what you checked and what you could not check. AI tools
   are fine if you understand and tested the result.

The documentation is Markdown in `docs/`. The website shows the same pages: after a change, run `npm run docs` and commit both.

## What fits

- **Keel only reads.** Nothing that moves money or places orders.
- **Private by default.** No telemetry and no Keel server. A new service that Keel contacts needs a good reason and an entry
  in the README and in [PRIVACY.md](PRIVACY.md).
- **Few packages.** Please ask before you add one.
- **Released database migrations never change.** Add a new one instead: people's data and backups depend on them.
- **Plain words** in the app and the docs, in English.

By contributing you agree that your work is published under Keel's licence, the [AGPL-3.0](LICENSE).

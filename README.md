# Keel

**Everything you earn, spend and invest, in one place, on your own computer.** Keel reads your bank accounts, depots,
crypto and other assets, and shows where your money goes, what you own and where you are heading.

![Keel's overview page with sample data](site/img/overview.webp)

- **One picture:** banks, brokers, exchanges, wallets, gold, property, pensions and debts in one net worth.
- **Honest numbers:** moving money to your savings or broker is not spending. It counts as invested when you buy something.
- **Less work:** rules sort your bookings into categories, and Keel finds your regular payments and price changes.
- **Looking ahead:** a budget, goals, a 90-day cash forecast and a what-if for the years to come.
- **Private:** no account, no tracking, no Keel server. Keel only reads: it cannot move money or place orders.
- **AI if you want it:** use your ChatGPT plan, OpenRouter, your own key or a local model, or ask in the Claude or ChatGPT desktop app. Keel works without.

Keel is an early version. Compare the first sync of each account with your bank's or broker's own app.

## Try it with sample data

[Open the demo](https://keel-finance.app/demo/) in your browser. It runs in that tab and is gone when you reload.

To run it on your computer, you need [Node.js 24 or newer](https://nodejs.org) and git.

```bash
git clone https://github.com/jonathantiedchen/keel.git && cd keel
npm install
npm run demo     # http://127.0.0.1:4330
```

The demo shows a year of sample data. It lives in memory only, next to your own Keel if you have one, and is gone when you
stop it with Ctrl-C.

## Install (Mac)

**[Download Keel for Mac](https://github.com/jonathantiedchen/keel/releases/latest/download/Keel.dmg)**, open `Keel.dmg` and drag Keel onto *Applications*. It needs Apple silicon
(M1 or newer) and macOS 13.5 or newer.

macOS blocks the first start, because Keel has no Apple developer account. [Allow it in System Settings](docs/install.md#mac).

Or install it in Terminal. You need [Node.js 24 or newer](https://nodejs.org) (`brew install node`) and git
(`xcode-select --install`):

```bash
curl -fsSL https://raw.githubusercontent.com/jonathantiedchen/keel/main/install.sh | bash
```

Keel opens at http://127.0.0.1:4319 and from then on starts when you log in. For this way:

- **Update:** run the same command again. You get the latest release; the [changelog](CHANGELOG.md) says what is new.
- **A certain version:** end the command with `| KEEL_VERSION=v0.1.0 bash`. An older version cannot open data that a newer one
  has upgraded.
- **Remove:** `bash ~/.local/share/keel/install.sh --uninstall`. Your data in `~/.keel` stays.
- **Linux:** the script installs Keel and tells you how to start it. Keel needs a running password store (GNOME Keyring,
  KWallet or KeePassXC) for the key to your data and does not start without one, so not on most servers. The demo needs none.
- **Windows:** no installer. Clone Keel as for the demo above, then run `npm run build` and `npm start`. Every change is
  tested to start on Windows, but connecting a bank there is not tested.

## First steps

1. **Connect a bank:** **Settings** → **Accounts** → *Bank account*. Keel guides you through the Enable Banking setup.
   Or import a CSV export from your bank.
2. **Add the rest:** a broker, exchange or wallet, and under *Other assets and debts* what Keel cannot see.
3. **Categorise:** pick a category in **Transactions**, then *make rule* so it happens by itself next time.
4. **Make a backup:** **Settings** → **Backup**. The key to your data is in this computer's keychain; without a
   backup, losing it means losing your data.

| What | How |
|---|---|
| N26, Trade Republic cash, PayPal and most EU banks | [Enable Banking](docs/banks.md), which allows personal use for your own accounts; check its current terms for costs |
| Depots: Trade Republic, Scalable, comdirect, ING, DKB, flatex and more | [Parqet](docs/brokers.md#parqet) |
| Trading 212, eToro, Kraken, Coinbase, Binance, Bitpanda, Bitcoin and Ethereum wallets | [Read-only key or address](docs/brokers.md#read-only-keys) |
| Anything else | [Bank](docs/files.md#bank-bookings) or [broker](docs/files.md#trades) CSV file, or by hand |

## Your data

Everything is in one encrypted file, `~/.keel/keel.db`. Its key is in your keychain, never on disk. Keel's page is only
reachable from your own computer. Before an update changes the database, Keel keeps a copy in `~/.keel/backups`.

There is no telemetry. These services are contacted, and apart from the daily look for a new version only for what you use:

| Service | When | What it gets |
|---|---|---|
| Enable Banking | connecting and syncing banks | your email for the guided setup (its sign-in runs on Google Firebase), then requests for your accounts |
| Parqet, or your broker or exchange | connecting and syncing | your key or sign-in, to read your holdings |
| mempool.space, publicnode.com | syncing a Bitcoin or Ethereum wallet | the wallet addresses you entered |
| FundFacts | when Keely looks up a fund after your Yes, and when it searches for one | your key and the fund's ISIN or the search words |
| Coinbase, xaus.com, European Central Bank, Danmarks Statistik | syncing or importing | which coins and currencies you hold, how far back your records go, and a Danish home's region and type; never amounts |
| GitHub | once a day, for the latest version number; you can switch it off. Also when you click *Look for updates* | nothing about you or your money |
| Your AI provider | using an AI feature | merchant names, sample booking texts and totals; for insights and the chat also your budget, goals, wealth, holdings and your own limits; for the chat also bookings, trades and fund reports, Keely's web searches unless you switch them off, and what you wrote under "About me" and "Instructions for Keely". No account names or numbers, unless you write them there |

Syncs run when you click, or on a schedule if you switch on *Sync automatically*. AI can run after each sync, if you switch
that on. More in [Privacy](PRIVACY.md), also on deleting your data. Found a security problem? See [SECURITY.md](SECURITY.md).

## Learn more

The [documentation](docs/README.md) has a page for everything, here and [on the website](https://keel-finance.app/docs/):

- [Banks](docs/banks.md), [brokers, crypto and wallets](docs/brokers.md), [files](docs/files.md): every connection step by step
- [Transactions and review](docs/transactions.md), [budget](docs/budget.md), [goals](docs/goals.md), [plan](docs/plan.md)
- [How Keel calculates](docs/how-it-works.md), and the known limits
- [AI](docs/ai.md): what each feature does and sends, and using Claude or ChatGPT
- [Backups](docs/backups.md) and [when something doesn't work](docs/troubleshooting.md)

## Development

Found a mistake or want to help? See [CONTRIBUTING](CONTRIBUTING.md).

```bash
npm install
npm run dev        # http://127.0.0.1:4319, restarts on changes
npm test
npm run typecheck
```

`npm run dev` opens your real data in `~/.keel`. Set `KEEL_DATA_DIR` to another folder to work on test data.
`npm run build && npm start` runs the production build.

To release: set the new number with `npm version --no-git-tag-version 0.2.0`, describe the changes in `CHANGELOG.md`, merge
both, then run this on the updated `main`, on the Mac with the signing key. The installer and the app offer the new version from then on.
Without `Keel.dmg` and its signature, the website's download and *Update now* would not work. More in [Inside Keel](docs/develop.md#the-mac-app).

```bash
npm ci && bash mac/build.sh && node mac/sign.mjs && node mac/update-test.mjs
V=$(node -p 'require("./package.json").version')
awk "/^## /{p=index(\$0,\"## $V \")==1;next} p" CHANGELOG.md | gh release create "v$V" build-mac/Keel.dmg build-mac/Keel.dmg.sig --target "$(git rev-parse HEAD)" --title "Keel $V" --notes-file -
```

Never change a database migration that has been released; add a new one.

```
src/core/        ledger, budget, holdings, encrypted database
src/connectors/  banks, Parqet, brokers, exchanges, wallets, prices
src/ai/          categorising, insights, chat
src/server/      local web server and API
src/mcp/         MCP server for Claude and ChatGPT
mac/             Mac app, see docs/develop.md
web/             the app (React, Vite); web/demo: the demo on the website, the same app with its database in the browser
docs/            the documentation; `npm run docs` turns it into the website's pages
site/            the website: static files (preview: npm run build:demo && npx vite site)
```

## Licence

[GNU Affero General Public License v3.0](LICENSE). You may use, change and share Keel. If you share a changed version, or
run one for others over a network, you must make its source available under the same licence. [Terms](TERMS.md) says in
plain words what to expect.

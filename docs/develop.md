# Inside Keel

For people who want to know how it is built, or change it. Keel is written in TypeScript, which Node.js runs directly. Only the
pages in the browser need a build step.

## The parts

| Folder | What is in it |
|---|---|
| `src/core/` | Ledger, budget, holdings, plan, backups and the encrypted database |
| `src/connectors/` | Banks, Parqet, brokers, exchanges, wallets, prices and exchange rates |
| `src/ai/` | Categorising, insights and the chat |
| `src/server/` | The local web server and its API |
| `src/mcp/` | The server that lets Claude read your ledger |
| `web/` | The app in the browser, built with React and Vite |
| `mac/` | The Mac app: a menu bar item that starts and stops the server |
| `docs/` | These pages, as Markdown |
| `site/` | The website, as static files |

## How data is stored

- Amounts are whole numbers in the smallest unit, such as cents, plus a currency. Shares are counted in billionths. That keeps
  every sum exact.
- What the bank sent is kept next to the booking. If the bank corrects it later, the earlier version is kept too.
- The database has a version number. A newer Keel upgrades it step by step and saves a copy first.

| Table | What is in it |
|---|---|
| `transactions` | Bookings, with their category and whether you or a rule set it |
| `trades` | Buys, sales, dividends, fees and taxes |
| `market_values` | The latest value of each holding, per source |
| `categories` | Their name, what they count as, and the name they were made with, which the code goes by |
| `rules` | Text to look for, and the category it gets |
| `goals` | Money set aside inside an account |
| `net_worth_history` | One figure per day |
| `manual_items` | Homes, cars, pensions and debts |

## The local API

The pages talk to the server through `/api/`. It exists for them only: every call needs the token of the running server, and it
can change with any version. To read your data from another program, use the [MCP server](ai.md#use-claude-with-keel).

## Work on it

```bash
npm install
KEEL_DATA_DIR=~/.keel-dev KEEL_PORT=4320 npm run dev
```

`npm run dev` restarts when a file in `src/` changes. **Without `KEEL_DATA_DIR` it opens your real data.** Before you open a pull request:

```bash
npm run typecheck
npm test
npm run build
```

How to take part is in [CONTRIBUTING](../CONTRIBUTING.md).

## The Mac app

It is not released yet. `Keel.app` contains Node.js and everything else Keel needs. It runs the server while it is open and shows
Keel in your browser. Build it on a Mac with Apple silicon and Apple's command line tools (`xcode-select --install`):

```bash
npm ci && bash mac/build.sh
```

This makes `build-mac/Keel.app` and `build-mac/Keel.dmg`, the disk image people will download.

Then check that it starts, finds its key again and leaves nothing running. This uses empty data on another port:

```bash
node .github/start-check.mjs app
```

**Opened normally, the app uses your real data in `~/.keel`.** It runs only from an Applications folder, and asks you to move it there
otherwise. If the install command's background service is there, the app asks whether to take its place:

1. It checks that it can read the key to your data. macOS may ask for permission. Without it, nothing changes.
2. It stops the service and starts Keel itself, with the same data folder and port.
3. Once Keel answers, it removes the service and starts at login instead. If Keel does not start, the service comes back.

The program in `~/.local/share/keel` stays, because Claude may still use the MCP server in it. While the app runs, the install command
stops without changing anything: both would use the same port.

### Guide for the download

This moves to [Install and update](install.md) when there is a download. You need a Mac with Apple silicon and macOS 13.5 or newer.

- **Install:** open `Keel.dmg`, drag Keel onto *Applications*, then open it there. Keel opens in your browser, and its icon appears
  in the menu bar. *Start at Login* is in its menu.
- **Update:** choose *See New Versions* in the menu and download the new `Keel.dmg`. Quit Keel, drag the new one onto *Applications*
  and choose *Replace*. Your data stays. Keel does not look for updates by itself.
- **Go back:** do the same with an older version. The [changelog](../CHANGELOG.md) says when it cannot open your data any more.
- **Use the install command instead:** switch off *Start at Login*, quit Keel and run the command. Your data stays.
- **Remove:** switch off *Start at Login*, quit Keel and move it to the Trash. Your data in `~/.keel` stays. To remove that too, see
  [Delete your data](security.md#delete-your-data).

The app must keep the signature Node.js comes with. The keychain knows Keel by it, so a newer version can read the key to your data
without asking again.

## These pages

They are written in `docs/` and turned into the website's pages by one script. After you change one, run it and commit both:

```bash
npm run docs
```

A test fails if you forget, or if a link leads nowhere.

## Licence

Keel is under the [AGPL-3.0](../LICENSE). You may use, change and share it. If you share a changed version or run one for others,
you have to publish its source under the same licence.

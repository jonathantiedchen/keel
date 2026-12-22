# Keel

Local-first, AI-native personal finance. One ledger for the whole chain:
**salary → spending → left over → invested → kept as cash**, with an agent that reads it through MCP.

This is the M1 walking skeleton: bank CSV import, categorisation rules, transfer detection,
the monthly cash-flow summary, a minimal web UI and a read-only MCP server.

## Try it with sample data

```bash
git clone https://github.com/jonathantiedchen/keel.git && cd keel
npm install
npm run demo     # http://127.0.0.1:4330
```

A year of made-up bookings, investments, goals and a budget, so every page has something to show. It needs Node.js 24 or
newer. The data lives in memory only: nothing is written to `~/.keel` or your keychain, it can run next to your own Keel,
and changes are gone when you stop it (Ctrl-C). Syncing, connecting accounts and restoring a backup are switched off.

## Install (Mac)

You need [Node.js 24 or newer](https://nodejs.org) (`brew install node`) and git (`xcode-select --install`). Then, in
Terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/jonathantiedchen/keel/main/install.sh | bash
```

It puts Keel in `~/.local/share/keel`, builds it, keeps it running in the background (it starts when you log in) and
opens http://127.0.0.1:4319. Your data lives in `~/.keel`, encrypted with a key in your keychain: make a backup
(**Settings → Backup and restore**) once you have data. Run the same command again to update. To remove Keel (your data
stays): `bash ~/.local/share/keel/install.sh --uninstall`. On Linux the script installs and tells you how to start it.

Then **Accounts** → *Bank account* sets up your own free Enable Banking application, which reads your banks.

## Run (development)

Requires Node 24+ (runs TypeScript directly, no build step for the server).

```bash
npm install
npm run dev      # http://127.0.0.1:4319
```

`npm run build && npm start` serves the production build. `npm test` and `npm run typecheck` check everything.

1. **Accounts** → add your accounts (connected ones appear by themselves). Use kind *Broker cash account* for Trade Republic's cash account.
2. **Import** → upload a CSV export per account. Keel matches the columns by name (German and English: Buchungstag, Betrag,
   Soll/Haben, Verwendungszweck, …), shows how it reads the file and what is missing, and lets you correct each column
   before importing. Re-importing an overlapping export skips what is already there. Pending, reverted and cancelled
   bookings are left out (Revolut, DKB, Comdirect's *offen*), a fee column is taken off the amount (Revolut), money in
   takes the payer as counterparty when the bank splits payer and payee (DKB), Windows-encoded files keep their umlauts
   (Comdirect, ING, Sparkasse), and a file with several accounts (Comdirect) is read up to the second account.
3. **Transactions** → set categories by hand, then *Make rule* so it happens automatically next time.
4. **Overview** → income, spending, left over, invested, kept as cash, savings and invest rate per month.

## Connect your banks (Enable Banking)

Keel reads N26, the Trade Republic cash account and most EU banks through [Enable Banking](https://enablebanking.com)
(PSD2 account information). Its restricted production mode is free for your own accounts.

The short way: **Accounts** → Bank account → enter your email. Enable Banking sends you a sign-in link; when you click
it, Keel creates your own application there (the key is made on your computer and stays in the encrypted database). Then
link your accounts in Enable Banking's control panel, which activates it. Keel notices and goes on to step 4 below.

This uses the calls of Enable Banking's own command-line tool, which are not part of its documented API. If it ever
stops working, set it up by hand:

1. Sign up at enablebanking.com and create a **Production** application with the redirect URL
   `http://127.0.0.1:4319/eb/callback`. Keep the private key file (`<application id>.pem`).
2. Activate the application in restricted mode by linking your own accounts in Enable Banking's control panel. Link
   every account you want in Keel: an account that is not linked never arrives, even if you sign in to its bank.
   Pick the same country in Keel as there: PayPal, for example, can be linked under Luxembourg.
3. In Keel: **Accounts** → Bank account → choose the key file (the application ID is read from its name) → Test and save.
   Keel asks Enable Banking whether the application works, and saves it only then.
4. Pick your country and bank → **Connect**. You sign in at your bank in a new tab; Keel stays open, links the
   accounts and imports the longest history the bank gives. **Sync now** fetches new bookings.

If Enable Banking refuses an `http://` redirect URL, register `https://127.0.0.1:4319/eb/callback` and set the same in
Keel. After the bank sign-in that page will not load: copy its address and paste it into the box Keel shows.

- Only booked transactions are imported; pending ones show up once booked. Each sync re-reads the last 10 days.
- Access lasts as long as the bank allows (N26 180 days, Trade Republic 90 days). Connect the same bank again to
  renew: the accounts and their history stay.
- The private key is stored inside the encrypted database. Keel calls Enable Banking only when you connect or sync
  (by hand, or on the schedule you set under *Sync automatically*).

## Depots at German banks and neobrokers (Parqet)

Open banking (Enable Banking) covers cash accounts only, not depots. Depots come from [Parqet](https://parqet.com)
through its official Parqet Connect API: whatever Parqet syncs with its Autosync (Trade Republic, Scalable Capital,
comdirect, ING, DKB, Consorsbank, flatex, Sparkassen, finanzen.net zero; Parqet's own list is the reference) arrives in
Keel. Keel asks only for read access and never sees your broker or Parqet password.

1. In the Parqet app, connect each broker with **Autosync**.
2. At [developer.parqet.com](https://developer.parqet.com) → Console → Integrations, create an integration with the
   **read** scope only and the redirect URL `http://localhost:4319/parqet/callback`. It stays private to your account.
3. In Keel: **Accounts** → Broker, exchange or wallet → pick your broker (e.g. Trade Republic) → paste the client ID → Save → **Connect Parqet** → approve.

Each Parqet portfolio becomes a broker account in Keel with its trades (buy, sell, dividend, transfer; ISIN, shares,
fees, taxes), the current market value of every holding and how the whole position moved since the previous close.
**Sync now** fetches what is new; **Sync all** (Accounts or Holdings) runs every bank, Parqet, every connected broker,
exchange and wallet, and the metal prices. With **Sync automatically** (Accounts) set to every 6, 12 or 24 hours, Keel
runs Sync all by itself while it is running; otherwise prices do not update by themselves. Holdings shows when each
source last synced. Banks allow about four unattended reads a day, so every 6 hours is the most often. Each buy in the trade list shows what
its shares are worth at today's price. Parqet holds a copy of
your portfolio on its servers; that is the price of this route.

## Brokers, crypto exchanges and wallets (read-only keys)

**Accounts** → *Broker, exchange or wallet*: pick the provider, paste a key that can only read, **Connect**. The first
sync checks the key; only a key that works is kept, inside the encrypted database, shown by its last four characters.

| Provider | What Keel reads | Key to create |
|---|---|---|
| Trading 212 | cash, positions, filled orders, dividends | Settings → API, Invest or Stocks ISA; read permissions only (account, portfolio, history) |
| eToro | cash, positions (buys at their cost, valued at the bid) | Settings → Trading → API Key Management, Real, **Read** |
| Kraken | balances, staked and earning ones included | Settings → API, only *Query funds* |
| Coinbase | balances, available and on hold | portal.cdp.coinbase.com, Secret API key, **ECDSA**, *View* |
| Binance | spot and Simple Earn balances | API Management, only *Enable Reading* |
| Bitpanda | crypto and fiat wallets | Settings → API Key, scopes Balance and Trade history |
| Bitcoin wallet | balance of the addresses you paste ([mempool.space](https://mempool.space)) | none: public addresses, never a seed or private key |
| Ethereum wallet | ether on the addresses you paste (public node at publicnode.com) | none |

Each connection becomes a broker account. Trades the provider lists are stored as they are; then every position is
**corrected to the count the provider holds**, so a history that is short, a wallet without one, staking rewards and
splits still add up. Shares that arrive that way are taken in at today's value (no made-up gain). Coins are valued at
Coinbase's public spot price in the currency you choose; the same coin held at two places adds up. Cash in the
valuation currency counts as the account's balance in net worth.

Not covered: XTB (it closed its API in March 2025; use its file export), short and leveraged eToro positions (counted
as cash), Ethereum tokens, Bitpanda stocks and metals, an xpub (paste addresses instead). Trading 212 reads its history
slowly on the first sync (20 pages a minute); after that only what is new. These connectors follow each provider's
documentation and are tested against it, not yet against every real account: check the first sync against the
provider's own app.

## Trades from any broker or crypto exchange (CSV)

**Import** → choose the broker account → upload the broker's transaction export. Tested with the exports of Trading 212,
Scalable Capital, Kraken (trades) and Coinbase. Keel recognises a trade export by its ISIN column, or a ticker, symbol or
pair column for crypto and brokers without ISINs (a pair loses its quote currency, and Kraken's XBT is BTC: XBTEUR is BTC), and matches date, type (buy/Kauf, sell/Verkauf, dividend/Ausschüttung, …), name, shares, amount or price, fees,
taxes and currency by their names in German or English. The preview shows how each column is read and the first trades;
correct any column there, and say whether the amount already includes the fees. Without a type column, a negative amount
is a buy, and otherwise a negative share count is a sale. Deposits, interest and other cash lines are skipped: the bank
side has them, and so are cancelled or pending orders. Coins sent away count as transferred out, coins received and
staking rewards as transferred in (valued at receipt). XTB and eToro only export Excel files: not supported yet.

## Trade Republic trades from a pytr export (fallback)

Trade Republic has no official API, and Enable Banking gives only its cash account. Trades come from
[pytr](https://github.com/pytr-org/pytr), an unofficial client that logs in like the app. Run it yourself; you confirm
the login in the Trade Republic app, and Keel never sees your PIN:

```bash
uvx pytr@0.4.10 export_transactions --format json --lang en --outputdir ~/Downloads/pytr
```

Then **Import** → choose the Trade Republic account → upload `~/Downloads/pytr/account_transactions.json`. Re-uploading a
newer export adds only what is new. Cash rows (deposits, card payments, interest) are skipped: the bank sync has them.

**Holdings** shows positions (shares, cost at average cost with fees, realised gain, dividends), trading per month and
every trade. A position marked *check* had a split, swap, spin-off or transfer, which can make its share count wrong.
pytr can break whenever Trade Republic changes its app; it is pinned to a version here on purpose.

## Physical gold and silver

**Holdings** → *Add a bar or coin*: name, metal, pieces, gross weight per piece (grams or troy ounces), purity in parts
per thousand (24k bars 999.9, Krugerrand 916.7), purchase date and price. Keel values the fine metal at the spot price
from [xaus.com](https://xaus.com/api) (free, no key, indicative mid-market), fetched only when you add a metal or click
*Update prices*. Dealers buy back below spot, so the value is an upper bound of what you would get. *Shop price ≈* is a rough range for buying the same piece (metal value plus a 4–12 % dealer premium).

## AI

**Settings** → *AI*: pick a provider (Anthropic, OpenAI, Google Gemini or OpenRouter), add its API key and choose a
model from the list that key can use. Each provider keeps its own key and model. Or pick **Local model (Ollama, LM
Studio)**: no key, Keel talks to the server on this Mac (default `http://127.0.0.1:11434/v1`; only addresses on this
Mac are accepted), so no booking text leaves it. Pull a model that follows JSON schemas well, e.g. `ollama pull qwen3:8b`. That one key powers every AI feature in
Keel; *Test* checks it with a tiny request. The key is stored inside
the encrypted database and only shown as its last four characters. Nothing is sent in the background.

**Categorise with AI** (Transactions): groups your uncategorised bookings by merchant and runs them through a pipeline,
cheapest first: rules, then merchants you categorised by hand before, then a decision model (Jev via OpenRouter, or
OpenAI Decisions) that picks one of your categories with a confidence. Answers above your threshold (Settings → AI →
Categorisation, default 90%) are applied as rules marked *auto* and can be undone. When a chat model is set up, the
rest get its second opinion: if both models pick the same category it is applied too; otherwise it waits for review.
Reference numbers in merchant names are ignored when grouping, and money in can be a refund of an expense category. Merchants nothing could place are not asked about again. With *Run after
each sync or import* switched on this happens automatically; otherwise use *Categorise now*. Accepting creates a rule,
so each merchant is asked about once. Sent: merchant names, up to three
sample texts, counts and totals per merchant. No account names, account numbers or dates.

**Insights** (its own page): is your money split and invested sensibly? Always the current picture (the six months up
to the last finished one), as ratios against common rules of thumb, computed by Keel and marked on track, close, off
target or unclear:
- *How you split your income* (50/30/20): a typical month's income (the median, so one-off inflows do not distort it)
  split into needs (Housing, Groceries, Insurance, Transport, Health), wants (Dining out, Leisure, Shopping, Travel,
  Subscriptions, Gifts, Other expenses), unsorted spending and what is left to save, adding up to 100 %. Targets: needs
  up to 50 %, wants up to 30 %, saving at least 20 %, housing up to 30 %. *What counts here* lists each part's
  categories per month. Rent paid through a transfer is taken from your budget plan.
- *Safety net*: emergency fund (or cash) in months of needs, 3 to 6; at least 10 % of income invested.
- *Portfolio*: holdings classified by name as broad index funds, themes, single stocks, leveraged products,
  commodities or private markets; core of about 70 % in broad index funds, leverage up to 5 %, themes and single stocks
  up to about 20 %, no single stock over 10 %.

*Analyse* asks your chat model for a verdict per card (a headline, at most two points, each a judgement with its
reason, and one concrete step using amounts Keel computed, such as the monthly saving that closes the emergency-fund gap) and the one or two most valuable changes. It builds on Keel's checks instead of recomputing, may give general
guidance about kinds of products, and never tells you to buy or sell a specific security. These are rules of thumb, not
personal financial advice.

**Ask about your money** (Insights): a chat that knows the same facts and may look things up, read-only, in up to four
steps: bookings by text and dates (with totals computed by Keel), trades, and any month's summary. It cannot change
anything. Each question sends the facts above plus the bookings it looks up; no account names or account numbers.

## Use your Claude subscription (Claude Desktop, Claude Code or any MCP client)

Keel's MCP server lets Claude read your ledger on your own Pro or Max plan, with no API key in Keel. **Settings → Use your
Claude subscription** shows the exact command and config for this Mac (absolute paths to Node and this checkout):

```bash
claude mcp add keel -- node /absolute/path/to/keel/src/mcp/main.ts
```

For Claude Desktop: Settings → Developer → Edit Config, add the `keel` entry to `claude_desktop_config.json`, restart.

Tools: `list_accounts`, `list_categories`, `search_transactions`, `cash_flow_summary`, `list_holdings`, `list_trades`,
`trading_activity`, `portfolio_summary`, `list_physical_assets`, `list_uncategorised_merchants`, `suggest_categories`.
The server opens the database with `query_only` on. The one exception is `suggest_categories`: it adds suggestions to
**Review**, checked like an AI model's (no transfer categories, no income for money out, only merchants still open),
and never applies them; accepting one in Keel creates the rule. So "categorise my uncategorised bookings in Keel" works
on your subscription. Whatever the client is, the data you ask about goes to that client's model provider.

Why not a "sign in with Claude" button: Anthropic does not allow other apps to offer a Claude.ai login or use a Pro or
Max plan for their requests. ChatGPT can only reach MCP servers on the internet, which would mean exposing your ledger,
so it is not offered.

## Property, pensions and debts

**Accounts** → *Property, pensions and debts*: a home, a car, pension savings, or what you still owe on a mortgage,
loan or credit card. You set the value (or the amount owed) and the date; *Update* records a new one. Net worth adds
what you own and subtracts what you owe.

## Net worth over time and regular payments

Keel records your net worth once a day while it runs (and after every sync), so **Overview → Net worth over time**
fills in from the day you start. Nothing is backfilled: past values of investments are not known.
**Regular payments** lists what comes back on a steady rhythm (weekly, monthly, quarterly, yearly) with a steady
amount, found in the last 15 months of bookings: rent, salary, subscriptions, insurance. It shows when each is next
expected and flags a price change of more than 5 % in the last three months.

## Plan

**Plan** looks ahead, in your net worth currency:
- **Next 90 days**: bank cash from today's balances, with each regular payment and income on the day it is due and your
  typical everyday spending (the median of the last six months, minus regular payments) spread evenly. It shows the
  lowest point, so you see a shortfall before it happens.
- **What if**: net worth year by year at your current pace (the median left over and invested of the last six complete
  months) against a what-if you set: save or invest more, a different return, a one-off such as a car. The invested part
  (securities, metals, pensions) earns the return monthly; cash, property and debts stay as they are. Before inflation
  and tax. *Save what-if* keeps it; *Back to my pace* drops it.
- **Last month in review**: income, spending, left over and invested against the six months before, the change in net
  worth from the recorded daily figures, and regular payments whose price changed.

**Goals** show how fast each goal grew between its first and latest confirmed balance, and the month it gets there at
that pace.

## How your data is handled

- One SQLite file at `~/.keel/keel.db` (override with `KEEL_DATA_DIR`), **encrypted** (SQLCipher format).
- The 256-bit key lives in the OS keychain (service `keel`), never on disk. Lose the keychain entry and the
  database cannot be opened. **Settings → Backup and restore** creates a portable password-encrypted copy
  that can restore without the original keychain; [recovery instructions](docs/backup-and-goals.md).
- The web server binds `127.0.0.1` only, rejects other `Host` headers (DNS rebinding) and requires a per-run token
  that only the page it serves can read.
- Before a new version upgrades the database, Keel copies it to `~/.keel/backups/before-upgrade-…db` (the newest
  three are kept). To go back to an older version, stop Keel and copy that file over `keel.db`; it opens with the same
  keychain key.
- No network calls besides what you start (connecting or syncing) and, only if you switch on *Sync automatically*, that
  same sync on its schedule. No telemetry.

## How the numbers work

- Money is integer minor units plus a currency code; no floats touch amounts.
- **Review** suggests transfers between your accounts and payments matching recorded asset purchases.
  Confirm a match to count the event once; unlink it to restore its separate treatment. Amount and date alone
  never create a new automatic link. Older automatic transfer links remain visible for review.
- Transfers, including bank → broker funding, are neither income nor spending. Actual asset purchases count as
  **invested**. A linked bank payment is excluded from spending, while its purchase remains invested once.
- Uncategorised bank transactions count by their sign; uncategorised broker transactions (mostly securities
  trades) are left out until categorised (*Securities trade* is a transfer category).
- Rules: case-insensitive "contains"; the newest matching rule wins; categories set by hand are never overwritten.

## Layout

```
src/core/    money, CSV import, encrypted DB + migrations, ledger, cash-flow summary, holdings (+ tests)
src/server/  local HTTP server and JSON API (zod-validated)
src/connectors/  Enable Banking and Parqet: sign-in, account linking, sync (+ tests against fake APIs)
src/mcp/     read-only MCP server (stdio)
web/         React UI (Vite)
site/        website: static HTML and CSS, no build (preview: npx vite site)
```

## Known limits (M1)

- Enable Banking sync is manual (*Sync now*); no schedule yet. A bank account you imported by CSV and then connect
  becomes a second account: connect banks before importing their CSVs.
- Market values come only from Parqet; positions from a pytr export show cost, not value. Splits and swaps are flagged,
  not applied. Parqet's `amount` is read as gross (fees and taxes separate), which is not yet checked on real data.
- Day-first dates assumed for `dd/mm/yyyy`.
- Reconciliation currently supports one full payment per purchase in the same currency. Split payments,
  cross-currency purchases and historical duplicate cleanup remain open; see [reconciliation notes](docs/reconciliation.md).
- Multi-currency months are shown per currency; no FX conversion yet.
- Physical metals: gold and silver only (the free price source has no platinum or palladium); no price history yet.
- Goals track manually confirmed allocations of existing bank cash. See [goals and recovery](docs/backup-and-goals.md).
- The cash forecast leaves out transfers to your own accounts (a savings plan into a depot) and irregular income;
  regular payments in other currencies are left out. The projection has one rate for everything invested, no inflation,
  tax or debt repayment schedule.

## Monthly budget and review

**Budget** starts with an example plan in round numbers. Edit income, groups, line items and notes, then **Save month’s plan**.
Each month has its own saved target; **Copy previous month** prepares the next plan without changing historical ones.
An unsaved month shows the example and is clearly labelled as having no saved target; Insights uses saved plans only.

Switch the Sankey between **Plan** and **Actual**, and use the monthly review table to see actual minus planned allocations.
Set category, merchant text and/or outgoing account filters for each line; all supplied filters must match. Transfers
and broker bookings require the explicit checkbox. Matching counts each outgoing booking once; overlapping matches,
unassigned bank spending and missing FX rates are exposed. Amounts use stored ECB reference rates and your month-start setting.
No match means unknown, not confirmed savings. Refunds and incoming withdrawals are not netted against outgoing allocations.
Savings lines measure contributions, rather than purchases or market performance. For a shared account where only the
combined contribution is available, use one combined budget line instead of trying to infer its downstream expenses.
Review requires complete imported/synced account history; it runs locally without an AI request or scheduled background work.

## Licence

[GNU Affero General Public License v3.0](LICENSE). You may use, change and share Keel; if you share a changed version,
or run one for others over a network, you must make your source available under the same licence.

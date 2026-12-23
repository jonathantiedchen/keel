# Accounts and data sources

How to get your banks, brokers and other assets into Keel. Everything here only reads: Keel cannot move money or place
orders.

- [Banks](#connect-your-banks-enable-banking) and [bank CSV files](#bank-bookings-from-a-file-csv)
- [Depots through Parqet](#depots-at-german-banks-and-neobrokers-parqet)
- [Brokers, exchanges and wallets](#brokers-crypto-exchanges-and-wallets-read-only-keys)
- [Trades from a CSV](#trades-from-any-broker-or-crypto-exchange-csv) and [from pytr](#trade-republic-trades-from-a-pytr-export-fallback)
- [Gold and silver](#physical-gold-and-silver), [property, pensions and debts](#property-pensions-and-debts)

## Connect your banks (Enable Banking)

Keel reads N26, the Trade Republic cash account and most EU banks through [Enable Banking](https://enablebanking.com)
(PSD2 account information). Its restricted production mode allows personal, non-commercial use
for your own accounts; check its [current terms](https://enablebanking.com/terms/) for costs.

The short way: **Accounts** → Bank account → enter your email. Enable Banking sends you a sign-in link; when you click
it, Keel creates your own application there (the key is made on your computer and stays in the encrypted database). Then
link your accounts in Enable Banking's control panel, which activates it. Keel notices and goes on to step 4 below.

This uses the calls of Enable Banking's own command-line tool, which are not part of its documented API. If it ever
stops working, set it up by hand:

1. Sign up at enablebanking.com and create a **Production** application with the redirect URL
   `http://127.0.0.1:4319/eb/callback`. Keep the private key file (`<application id>.pem`).
   For the privacy and terms addresses use Keel's [privacy](../PRIVACY.md) and [terms](../TERMS.md) pages on GitHub.
2. Activate the application in restricted mode by linking your own accounts in Enable Banking's control panel. Link
   every account you want in Keel: an account that is not linked never arrives, even if you sign in to its bank.
   Pick the same country in Keel as there: PayPal, for example, can be linked under Luxembourg.
3. In Keel: **Accounts** → Bank account → choose the key file (the application ID is read from its name) → Test and save.
   Keel asks Enable Banking whether the application works, and saves it only then.
4. Pick your country and bank → **Connect**. You sign in at your bank in a new tab; Keel stays open, links the
   accounts and imports the longest history the bank gives. **Sync** fetches new bookings.

If Enable Banking refuses an `http://` redirect URL, register `https://127.0.0.1:4319/eb/callback` and set the same in
Keel. After the bank sign-in your browser warns that the connection to `127.0.0.1` is not private: Keel makes its own
certificate for that page, which no authority has signed. It is Keel on your own computer, so continue to the page. If
your browser does not let you, copy the page's address and paste it into the box Keel shows. Do this only for
`127.0.0.1`, never for a warning on your bank's pages. The certificate needs `openssl`, which macOS and most Linux
systems include. Without it (Windows), use the copied address.

- Only booked transactions are imported; pending ones show up once booked. Each sync re-reads the last 10 days.
- Access lasts as long as the bank allows (N26 180 days, Trade Republic 90 days). Connect the same bank again to
  renew: the accounts and their history stay.
- The private key is stored inside the encrypted database. Keel calls Enable Banking only when you connect or sync
  (by hand, or on the schedule you set under *Sync automatically*).

## Bank bookings from a file (CSV)

**Accounts** → *Account by hand*, then **Import** → upload the bank's CSV export. Keel matches the columns by name (German
and English: Buchungstag, Betrag, Soll/Haben, Verwendungszweck, …), shows how it reads the file and what is missing, and
lets you correct each column before importing. Importing an overlapping export again skips what is already there.

- Pending, reverted and cancelled bookings are left out (Revolut, DKB, Comdirect's *offen*).
- A fee column is taken off the amount (Revolut), and money in takes the payer as counterparty when the bank splits payer
  and payee (DKB).
- Windows-encoded files keep their umlauts (Comdirect, ING, Sparkasse). A file with several accounts (Comdirect) is read up
  to the second account.
- `dd/mm/yyyy` dates are read day first.
- An account you imported by CSV and connect later becomes a second account, so connect a bank before importing its CSV.

## Depots at German banks and neobrokers (Parqet)

Open banking (Enable Banking) covers cash accounts only, not depots. Depots come from [Parqet](https://parqet.com)
through its official Parqet Connect API: whatever Parqet syncs with its Autosync (Trade Republic, Scalable Capital,
comdirect, ING, DKB, Consorsbank, flatex, Sparkassen, finanzen.net zero; Parqet's own list is the reference) arrives in
Keel. Keel asks only for read access and never sees your broker or Parqet password.

1. In the Parqet app, connect each broker with **Autosync**. Run it again after you trade: Parqet does not do that by itself.
2. At [developer.parqet.com](https://developer.parqet.com) → Console → Integrations, create an integration with the
   **read** scope only and the redirect URL `http://localhost:4319/parqet/callback`. It stays private to your account.
3. In Keel: **Accounts** → Broker, exchange or wallet → pick your broker (e.g. Trade Republic) → paste the client ID → Save → **Connect Parqet** → approve.

Each Parqet portfolio becomes a broker account in Keel with its trades (buy, sell, dividend, transfer; ISIN, shares,
fees, taxes), the current market value of every holding and how the whole position moved since the previous close.
**Sync** fetches what is new; **Sync all** (Accounts or Holdings) runs every bank, Parqet, every connected broker,
exchange and wallet, and the metal prices. With **Sync automatically** (Accounts) set to every 6, 12 or 24 hours, Keel
runs Sync all by itself while it is running; otherwise prices do not update by themselves. Banks allow about four
unattended reads a day, so every 6 hours is the most often. Parqet holds a copy of your portfolio on its servers; that is
the price of this route.

Parqet fetches new trades only when you start its sync, and Keel cannot start it. When the broker's cash account paid for something after Parqet's newest
activity and no trade matches, Keel says that your holdings are probably incomplete: click **Refresh** in
Parqet (web app for Trade Republic and Scalable Capital, phone app for the others), then **Sync all** in Keel. Money that comes back within five days, as when
an order is only partly filled, is taken off; a payment that came back whole is not counted. This needs the broker's cash account connected in Keel too.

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

Trade Republic has no official API, and Enable Banking gives only its cash account. Its app exports a CSV (your profile →
Account statements → Transaction export), which Keel is not tested with yet. The other way is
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

Switch it on under **Settings** → *What you hold*. Then **Holdings** → *Physical gold and silver* → *Add*: name, metal, pieces, gross weight per piece (grams or troy ounces), purity in parts
per thousand (24k bars 999.9, Krugerrand 916.7), purchase date and price. Keel values the fine metal at the spot price
from [xaus.com](https://xaus.com/api) (free, no key, indicative mid-market), fetched only when you add a metal or click
*Update prices*. Dealers buy back below spot, so the value is an upper bound of what you would get. *in a shop ≈* is a rough range for buying the same piece (metal value plus a 4–12 % dealer premium).

## Property, pensions and debts

**Accounts** → *Other assets and debts*: a home, a car, a pension, valuables, or what you still owe on a mortgage, loan or
credit card. Kinds of assets you do not see are switched off under **Settings** → *What you hold*. You set the value (or the amount owed) and the date; *Update* records a new one. Net worth adds
what you own and subtracts what you owe.

Between your own values Keel can estimate: a home in Denmark follows the official price index of Danmarks Statistik for
its region and type, and a vehicle loses a fixed share each year. Estimates are marked, and entering a value restarts them.

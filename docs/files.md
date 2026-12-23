# Files

For a bank or broker without a connection, or for bookings older than your bank gives. Open **Settings** → **Import**, choose
the account the file belongs to, and choose the file. You see a preview first, and nothing is saved until you click *Import*.

No account yet? Add one under **Settings** → **Accounts** → *Account by hand*.

## Bank bookings

Export a CSV from your bank. Keel matches the columns by their names in German and English, such as Buchungstag, Betrag or
Verwendungszweck. It shows how it reads each one and what is missing. Change any column that is wrong, and the preview
follows. Keel remembers your choice, and the account, for the next file with the same layout. To choose the account yourself,
open *Import a file* in its ⋯ menu under **Accounts**.

| Column | What Keel does with it |
|---|---|
| Booking date | Needed. `2026-11-03`, `03.11.2026` and `03/11/2026` work, day first |
| Amount | Needed. Either one column with a minus for money out, or two for money out and money in |
| Counterparty, description | The name you see, and the text rules can look for |
| Currency | If there is none, the account's currency |
| Payer | For banks that split payer and payee, such as DKB. Money in takes the payer's name |
| Fee | Taken off the amount, as at Revolut |
| Status | Pending, reverted and cancelled bookings are left out |

- **Importing twice is safe.** Bookings Keel already has are skipped, so files may overlap.
- Umlauts survive in files from comdirect, ING and Sparkasse, which are not written in UTF-8.
- A file with several accounts, as comdirect makes them, is read up to the second account.
- Lines Keel cannot read are listed with their number and the reason.

## Trades

Choose a broker account, then your broker's transaction export. Keel recognises it by its ISIN column, or by a ticker or
pair column for crypto. It is tested with the exports of Trading 212, Scalable Capital, Kraken and Coinbase.

- **Fees.** Say whether the amount already includes them. The preview has a box for that.
- **No type column?** A negative amount is a buy. Without a sign there, a negative number of shares is a sale.
- **Cash lines** such as deposits and interest are left out, because the bank side has them. So are cancelled and pending
  orders.
- **Coins you sent away** count as transferred out. Coins received and staking rewards count as transferred in, at their
  value that day.
- **No current price.** Holdings from a file show what you paid, not what they are worth today.

Excel files do not work. Save them as CSV first.

## Trade Republic

The easiest way is [Parqet](brokers.md#parqet). There are two ways without it.

**The CSV from the app.** In your profile, open Account statements → Transaction export. Keel has not been tested with this
file, so look closely at the preview.

**pytr**, an [unofficial tool](https://github.com/pytr-org/pytr) that signs in like the app. You run it yourself and confirm
in the Trade Republic app. Keel never sees your PIN:

```bash
uvx pytr@0.4.10 export_transactions --format json --lang en --outputdir ~/Downloads/pytr
```

Then import `~/Downloads/pytr/account_transactions.json` into the Trade Republic account. It can stop working whenever Trade
Republic changes its app.

## What Keel cannot read

Excel, PDF, and the bank formats OFX, QIF, MT940 and CAMT.053.

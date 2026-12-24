# Files

For a bank or broker Keel can't connect to, or for older bookings.

1. Export a CSV from your bank or broker.
2. Open **Settings** → **Import** and choose the account and the file. No account yet? Add one under **Accounts** → *Account by
   hand*.
3. Check the preview, then click *Import*.

Excel, PDF, OFX, QIF, MT940 and CAMT.053 do not work.

## Bank bookings

Keel finds the columns by itself, in German and English. It needs a date and an amount. If a column is wrong, change it in the
preview, and Keel remembers it for the next file.

Files may overlap. Bookings Keel already has are skipped.

## Trades

This is tested with exports from Trading 212, Scalable Capital, Kraken and Coinbase. In the preview, say whether the amounts
already include fees.

Holdings from a file show what you paid, not what they are worth today.

## Trade Republic

[Parqet](brokers.md#parqet) is the easiest way. Without it:

- **CSV from the app:** in your profile, Account statements → Transaction export. Keel is not tested with this file, so check the
  preview closely.
- **pytr**, an [unofficial tool](https://github.com/pytr-org/pytr) you run yourself. Keel never sees your PIN. Run this, then import
  `~/Downloads/pytr/account_transactions.json`:

```bash
uvx pytr@0.4.10 export_transactions --format json --lang en --outputdir ~/Downloads/pytr
```

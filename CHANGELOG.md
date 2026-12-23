# Changelog

What changed for people who use Keel, newest first. How to update: [README](README.md#install-mac).

## 0.1.3 (2026-12-23)

- **Plan:** your net worth next to the median household of each age group in Germany (Bundesbank survey 2023), and the month
  you reach each goal at your pace so far. They replace the savings guideline, a US rule of thumb.
- The bank setup and the guides no longer say that Enable Banking is free. It allows personal use for your own accounts;
  check its current terms for costs.
- Every change to Keel is now tested to start on macOS, Linux and Windows. Connecting a bank on Windows is still untested.

## 0.1.2 (2026-12-23)

- **Linux:** Keel keeps the key to your data only in a password store that survives a restart (GNOME Keyring, KWallet or
  KeePassXC), and does not start without one. Before, the key could be lost when the computer restarted. If you used Keel
  on Linux without such a store, make a backup in Keel before you update, and restore it afterwards.
- When Keel cannot start, it says why in one sentence: the port is in use, it is not built yet, or the keychain is missing.
- `npm start` and `npm run demo` no longer use commands that the Windows prompt does not know. Windows is still untested.
- The app says "this computer" instead of "this Mac".

## 0.1.1 (2026-12-22)

- The example budget is in euros. Budgets you saved stay as they are.

## 0.1.0 (2026-12-22)

The first release.

- **Accounts:** most EU banks and PayPal through Enable Banking with a guided setup, depots through Parqet, brokers, crypto
  exchanges and wallets with read-only keys, CSV files, and gold, property, pensions and debts by hand.
- **Overview:** income, spending, investing and net worth. Transfers between your own accounts do not count as spending.
- **Bookings:** categories, rules, regular payments and price changes, and a review list for what is unclear.
- **Looking ahead:** budget, goals, a 90-day cash forecast and a plan for the years to come.
- **AI, if you want it:** categorising, insights and a chat, with your own key, a local model or your Claude subscription.
- **Your data:** one encrypted file on your computer, backups with a password, and a button that hides all amounts.
- **Demo:** `npm run demo` shows Keel with sample data.

Known limits are listed in [How Keel works](docs/how-it-works.md).

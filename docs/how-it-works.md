# How Keel calculates

Every figure comes from your own bookings, by rules you can read here. No AI is involved.

## Income, spending, invested

- A booking with a category counts by that category. A bank booking without one counts by its sign.
- In a broker account, a booking without a category is left out, because most of them are purchases of shares.
- Transfers you [linked](transactions.md#review), money sent to your broker included, are neither income nor spending.
- What you buy counts as **invested**, on the day you buy it. If you link the bank payment to the purchase, the money counts once.
- Keel never links two bookings by itself. An equal amount and a near date are only a reason to ask you.

## Typical month

The middle value of up to six full months. The plan and the insights use it, so one bonus or one holiday does not bend them.

## Regular payments

Bookings with the same name that came back weekly, monthly, quarterly or yearly in the last 15 months. There have to be three,
or two if it is yearly, and three quarters of them have to be within 20 % of the usual amount. A new price is one that moved by
more than 5 % in the last three months or so. For payments not seen often enough, see
[Payments you expect](overview.md#payments-you-expect).

## Holdings

Average cost, buying fees included. A sale takes its share of that average with it, and the difference is the realised gain.

## Net worth

Cash, investments, metals and other assets, minus debts. An account whose balance Keel does not know is left out, and the
**Overview** says so.

## Other currencies

Amounts stay in their own currency. Keel converts them only to show them, at the European Central Bank's rate of that day, and
marks the result as approximate. If there is no rate, the amount is left out.

## The next 90 days

Today's bank balances, plus each regular payment and each one you entered on its date, minus everyday spending spread evenly.

## The next years

Your typical month carried forward. Securities, metals and pensions grow each month at the return you set. Cash, property and debts
stay as they are.

## Known limits

- Share splits, swaps and spin-offs are marked for you to check, not applied.
- Holdings from a file show what you paid, not what they are worth today.
- A payment can be linked to one purchase only, for the full amount and in the same currency
  ([development notes](reconciliation.md)).
- A booking has one category. You cannot split it.
- Gold and silver only, no platinum or palladium.
- The forecast leaves out transfers, irregular income and regular payments in other currencies.
- The years ahead leave out inflation, tax and the repayment of debts.

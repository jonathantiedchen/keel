# How Keel works

What Keel counts, and what the Budget, Plan and net worth pages show.

## How the numbers work

- Money is integer minor units plus a currency code; no floats touch amounts.
- **Review** suggests transfers between your accounts and payments matching recorded asset purchases.
  Confirm a match to count the event once; unlink it to restore its separate treatment. Amount and date alone
  never create a new automatic link. Older automatic transfer links remain visible for review.
- Transfers, including bank → broker funding, are neither income nor spending. Actual asset purchases count as
  **invested**. A linked bank payment is excluded from spending, while its purchase remains invested once.
- Uncategorised bank transactions count by their sign; uncategorised broker transactions (mostly securities
  trades) are left out until categorised (*Securities trade* is a transfer category).
- Rules: case-insensitive "contains"; the longest matching text wins, and among equally long ones the newest. Categories
  set by hand are never overwritten.
- One currency per view: other currencies are converted at the ECB reference rate of their day and marked approximate.
  Amounts without a rate are left out.

## Budget

**Budget** → *Plan* starts with an example plan in round numbers. Edit income, groups, line items and notes, then **Save**.
Each month has its own saved target; **Copy previous month** prepares the next plan without changing historical ones.
An unsaved month shows the example and is clearly labelled as having no saved target; Insights uses saved plans only.

Switch the Sankey between **Plan** and **Actual**, and use the monthly review table to see actual minus planned allocations.
Set category, merchant text and/or outgoing account filters for each line; all supplied filters must match. Transfers
and broker bookings require the explicit checkbox. Matching counts each outgoing booking once; overlapping matches,
unassigned bank spending and missing FX rates are exposed. Amounts use stored ECB reference rates and your month-start setting.
No match means unknown, not confirmed savings. Refunds and incoming withdrawals are not netted against outgoing allocations.
Savings lines measure contributions, rather than purchases or market performance. For a shared account where only the
combined contribution is available, use one combined budget line instead of trying to infer its downstream expenses.
The review needs complete account history. It runs locally, without an AI request.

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
- **Net worth by age in Germany**: your net worth next to the median household of each age group (Bundesbank household
  wealth survey 2023), with your group marked once you enter your birth year. It is context, not a target: the figures
  are per household, not per person, and do not account for years spent studying.
- **On track for your goals**: the month you reach each goal at your pace so far.
- **The last month in review**: income, spending, left over and invested against the six months before, the change in net
  worth from the recorded daily figures, and regular payments whose price changed.

**Goals** follow a whole account, such as a savings account, or part of one that you confirm yourself. They show how fast
each goal grew (from the bookings, or between your first and latest confirmed balance) and the month it gets there at that
pace.

## Needs you

**Overview → Needs you** lists what is worth a look, each a click away: suggestions and transfers to review, a missing
budget plan, old balances, and
- **a shortfall ahead**: the 90-day forecast drops below zero;
- **a budget line running over**: this month's spending is above your saved plan. Lines that count transfers are left out,
  since more than planned there is saving;
- **a new price** for a regular payment, for about three months after it changed.

It is worked out on your computer from the latest bookings, without AI. **×** hides an item until it says something new: a
different price or number of suggestions, another month, or a budget line going over by another quarter of its plan.

## Known limits

- Splits, swaps and spin-offs are marked for you to check, not applied to share counts.
- A payment can be linked to one purchase, for the full amount and in the same currency
  ([reconciliation notes](reconciliation.md)).
- Positions show a market value when they come from Parqet or a connected broker, exchange or wallet. Positions from a file
  show cost only.
- Gold and silver only, no platinum or palladium.
- The cash forecast leaves out transfers to your own accounts, irregular income, and regular payments in other currencies.
  The projection uses one rate for everything invested, without inflation, tax or debt repayments.
- Goals need a connected account. For part of an account, such as a savings pot, you update the amount yourself ([goals and backups](backup-and-goals.md)).

# Transactions and review

Every booking from every account in one list.

![Keel's list of bookings by day, each with its account and category](../site/img/transactions.webp)

Search by name or text, or open *Filters* for category, account, direction, dates, amounts and currency. *List* is easier to
read, *Table* fits more on the screen.

## Categories

Pick a category next to a booking. What you set by hand always stays. No rule and no AI changes it.

Keel comes with a list, such as Housing, Groceries, Dining out and Subscriptions. One of them, *Securities trade*, is for money
that went into investments and is not spending.

Under **Settings** → **Categories** you can change the list:

- **Rename:** click a category. Its bookings, rules and budget lines stay with it, and Keel goes on treating it as before: a renamed
  *Salary* still tells when payday is. So rename for another word, not for another meaning.
- **Add:** give it a name and say what it counts as: spending, income, invested, or money between your own accounts. That cannot be
  changed later. In [Insights](insights.md), your own spending categories are neither needs nor wants.

You cannot delete a category yet.

A booking without a category still counts: money in as income, money out as uncategorised spending. In a broker account it is
left out until you give it a category, because most bookings there are purchases of shares.

## Rules

Click *make rule* next to a booking you sorted by hand. The next bookings with the same name get the category by themselves.

Under **Settings** → **Categories** you see all of them, can search, delete, and add your own: a text to look for in the name, in
the booking text, or in either.

- Capital letters don't matter, and the text can be anywhere.
- If several rules match, the longest text wins. Among equally long ones it is the newest.
- A rule looks only at text, not at the amount or the account.

## Review

The number in the menu says how much is waiting. There are three parts.

**Categories** are suggestions from AI, if you use it, or from [Claude](claude.md). Accepting one also makes a rule. What
Keel applied by itself is listed below, with *Undo*. After you accept or reject, *Undo* takes it back: the rule goes, and
categories you had set by hand return.

**Internal movements** are bookings that look like one event:

| Kind | What Keel looks for | Once you link them |
|---|---|---|
| Transfer | Money out of one of your accounts and into another, up to three days apart | Neither income nor spending |
| Purchase | A payment and a purchase of the same amount and currency, up to seven days apart | Counts once, as invested |
| Same payment | A PayPal payment your bank lists too | Counts once, as the booking at your bank |

Link the right ones, or choose *Not a match* and Keel does not suggest that pair again. You can unlink at any time.

**Data checks** look for bookings that may be there twice and for accounts that look the same. They only read. Two equal
bookings are not proof of a mistake, so Keel never deletes one by itself.

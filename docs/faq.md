# Questions and answers

Short answers to what people ask first.

## Getting started

### What does Keel cost?

Nothing. Keel is free and open source. Enable Banking, which connects your bank, allows personal use for your own accounts; check its current terms for costs. If you add an AI key, you pay that provider for what you use.

### Can someone host Keel for me?

Not today. Keel has no sign-in and expects that only you can reach it, so it isn't made for a server or a hosting service. It runs on your own computer, and your data stays there. [Why that matters](security.md#what-it-cannot-protect-against)

### What do I need?

A Mac with Apple silicon and macOS 13.5 or newer. Download the app, drag it into Applications and allow it once in System Settings. Or install Keel with one line in Terminal, which needs Node.js 24 or newer and git. On Linux that line works too, but you start Keel yourself. For Windows there is no installer yet. [How to install](install.md)

### Can I look around before I connect my bank?

Yes. The demo runs in your browser with a year of sample data. No account, nothing to install, and it's gone when you reload. [Try the demo](https://keel-finances.vercel.app/demo/)

### How finished is it?

It's an early version, made by one person. The broker and exchange connections follow each provider's documentation but haven't been tried on every kind of account. Compare the first sync with your bank's or broker's own app.

### Can I use it on my phone?

No. Keel answers only to the computer it runs on. That keeps your data off the network, but it also means no phone app.

## Banks and accounts

### Does my bank work?

N26, Trade Republic, PayPal and most banks in the EU do. For any other bank you can import a CSV file.

### Can Keel move my money?

No. Every connection can only read. Keel can't make a transfer or place an order.

### Does Keel see my bank password?

No. You sign in on your bank's own page. Keel only gets permission to read, and that runs out after a while.

### Why do I have to sign in to my bank again?

Banks limit how long an app may read. At N26 it's 180 days, at Trade Republic 90. Connect the same bank again, and your accounts and history stay.

### How far back does my history go?

As far as your bank allows. Keel asks for the longest history on the first sync. Older bookings can come from a CSV file. Connect the bank first, then import the file into that account.

### Why do I need Parqet for my depot?

Open banking covers cash accounts, not depots. Parqet already connects to many brokers and has an official way to read that data. The price is that Parqet keeps a copy of your portfolio. Trading 212 and eToro work without it.

### A payment is missing. Why?

It may still be pending. Banks pass a payment on once it's booked, often a day or two later. If it's older, see [Bookings are missing](troubleshooting.md#bookings-are-missing).

## Your numbers

### Why isn't money I send to my broker spending?

Because it's still yours. Keel treats it as moved, and counts it as invested when you buy something with it. You confirm each match once.

### Why does my net worth chart start today?

Keel records the figure once a day from the day you start. It doesn't know what your investments were worth before, so it doesn't guess.

### Keel put something in the wrong category. What now?

Pick the right one in Transactions. It stays, whatever the rules say. Choose **make rule**, and the next bookings from the same shop follow.

### Can I leave an account out?

Yes. Exclude it, and it no longer counts anywhere. Keel keeps its data, so you can bring it back at any time.

### What about other currencies?

Keel converts them at the European Central Bank's rate of that day and marks the result as approximate.

## Privacy and safety

### Who can see my data?

You. It's in one encrypted file on your computer, and there is no Keel server. The services you connect see what passes through them: Enable Banking your bank data, Parqet your portfolio, an AI provider what you send it. [What goes where](security.md#what-leaves-your-computer)

### What if my computer breaks or is stolen?

Restore your backup on another one with your password. So make one early and keep it somewhere else. Without a backup, nobody can open the file once its key is gone, and that includes us. A thief needs your computer's password to get at the key.

### How do I get rid of everything?

Remove Keel, then delete the folder `~/.keel`, the entries named `keel` in your keychain and your backups. Then delete the access you created at Enable Banking, Parqet or an exchange. [Step by step](security.md#delete-your-data)

### Someone is looking over my shoulder.

Click **Hide amounts**, and the numbers disappear until you want them back.

## AI

### Do I need AI?

No. Accounts, budget, holdings, goals and plan work without it. AI helps with sorting, comments on your numbers and answers questions.

### What does the AI get to see?

For sorting: shop names, a few booking texts and totals. For questions also your income, spending, budget, goals and holdings, the bookings it looks up, and what you wrote about yourself. Never your account names or numbers, unless you write them yourself. With a model on your own computer, nothing goes to a provider. If you connect Claude to Keel, it can read your account names too. [The full list](ai.md#what-is-sent)

### Does it search the web?

Yes, for facts your own data doesn't have, such as what a fund costs. It works with Anthropic, OpenAI and OpenRouter, and links its sources. Only Keely's question goes out, and you can switch it off. [More about it](ai.md#web-search)

### Can it change things by itself?

It can sort bookings when it's at least 90 % sure. Those are marked, and you can undo them. Anything it suggests in the chat happens only after you click **Yes**.

### Can I trust its numbers?

The sums come from Keel, not from the model. The model can still misread what they mean, so check what matters.

### Does it tell me what to buy?

No. It compares your months with common rules of thumb, such as three to six months of expenses in reserve. It never tells you to buy or sell a particular investment, and it isn't financial advice.

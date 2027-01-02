# Questions and answers

Short answers to what people ask first.

## Getting started

### What does Keel cost?

Nothing. Keel is free and open source. Enable Banking, which connects your bank, allows personal use for your own accounts; check its current terms for costs. If you add an AI key, you pay that provider for what you use.

### What do I need?

A Mac with Apple silicon and macOS 13.5 or newer. Older Macs and Linux work too, with one line in Terminal. For Windows there is no installer yet. [How to install](install.md)

### Is there a phone app or a hosted version?

No. Keel answers only to the computer it runs on. That keeps your data off the network. [Why that matters](security.md#what-it-cannot-protect-against)

### How finished is it?

It's an early version, made by one person. Not every broker and exchange has been tried with every kind of account, so compare the first sync with your bank's or broker's own app.

## Banks and brokers

### Does my bank work?

N26, Trade Republic, PayPal and most banks in the EU do. For any other bank you can import a CSV file. [Connect a bank](banks.md)

### Can Keel move my money or see my password?

No. Every connection can only read, and you sign in on your bank's own page.

### Why do I have to sign in to my bank again?

Banks limit how long an app may read. At N26 it's 180 days, at Trade Republic 90. Connect the same bank again, and your accounts and history stay.

### Why do I need Parqet for my depot?

Open banking covers cash accounts, not depots. Parqet already connects to many brokers and has an official way to read that data. The price is that Parqet keeps a copy of your portfolio. Trading 212 and eToro work without it.

## Your numbers

### Why isn't money I send to my broker spending?

Because it's still yours. Keel treats it as moved, and counts it as invested when you buy something with it. You confirm each match once.

### Keel put something in the wrong category. What now?

Pick the right one in Transactions. It stays, whatever the rules say. Choose **make rule**, and the next bookings from the same shop follow.

## Privacy

### Who can see my data?

You. It's in one encrypted file on your computer, and there is no Keel server. The services you connect see what passes through them. [What goes where](security.md#what-leaves-your-computer)

### What if my computer breaks or is stolen?

Restore your backup on another one with your password. So make one early and keep it somewhere else. Without a backup, nobody can open the file once its key is gone, and that includes us. [Make a backup](backups.md)

## AI

### Do I need AI?

No. Accounts, budget, holdings, goals and plan work without it. AI helps with sorting, comments on your numbers and answers questions.

### Can I use the AI I already have?

Yes. Sign in with ChatGPT to use your plan, connect OpenRouter, add a key from Anthropic, OpenAI, Google Gemini, Grok or DeepSeek, or use a model on your computer. Or chat about your money in the Claude or ChatGPT desktop app. [Set it up](ai.md)

### What does the AI get to see?

For sorting: shop names, a few booking texts and totals. For questions also your income, spending, budget, goals and holdings, the bookings it looks up, and what you wrote about yourself. Never your account names or numbers, unless you write them yourself. With a model on your own computer, nothing goes to a provider. If you connect Claude or ChatGPT to Keel, they can read your account names too. [The full list](ai.md#what-is-sent)

### Can it change things by itself?

It can sort bookings when it's at least 90 % sure. Those are marked, and you can undo them. Anything it suggests in the chat happens only after you click **Yes**.

### Can I trust what it says?

The sums come from Keel, not from the model. The model can still misread what they mean, so check what matters. It never tells you to buy or sell a particular investment, and it isn't [investment advice](ai.md#not-investment-advice).

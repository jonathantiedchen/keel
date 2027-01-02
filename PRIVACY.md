# Privacy

*Last changed: 2 January 2027. This page is about the Keel app.*

**Keel runs on your own computer. Its maintainer receives none of your data:** there is no Keel account, no Keel server
and no tracking. If someone else runs Keel for you, or gave you a changed version, ask them how they handle your data.

## What Keel stores, and where

- **Your finances and access keys** are in one encrypted file, `~/.keel/keel.db`: accounts, bookings, holdings, goals,
  settings, chats with the AI, and the keys for the services you connect. The key to that file is in your computer's
  keychain.
- **Automatic copies** are in `~/.keel/backups`: up to three from before updates, encrypted with the same key, and one
  from before each restore, encrypted with the password used for that restore.
- **Backups you make** are encrypted with your password and also contain your access keys. You decide where to keep them.
  If you switch on automatic backups, Keel saves them in the folder you choose and keeps a key made from the password, not
  the password. In a synced folder, the encrypted file also goes to that service.
- **A log** of starts and technical errors is in `~/.keel/keel.log` on a Mac. It is not encrypted.
- **Your browser** remembers display choices such as light or dark. Keel sets no cookies.

Bank and broker passwords never reach Keel: you enter them with your bank or broker.

## What leaves your computer

Keel contacts these services directly, and only for the features you use. The one exception is the daily look for a new version. Like every website you visit, they see your
internet address. Their own privacy terms apply.

| Service | When | What it gets |
|---|---|---|
| [Enable Banking](https://enablebanking.com/privacy/) | connecting and syncing banks | your email for the guided setup, whose sign-in runs on Google Firebase; then requests for your accounts. Your bank data passes through it on the way to you |
| Parqet, or the broker or exchange you connect | connecting and syncing | your key or sign-in, to read your holdings |
| mempool.space, publicnode.com | syncing a Bitcoin or Ethereum wallet | the wallet addresses you entered |
| Coinbase | syncing exchanges or wallets | which coins you hold, to look up prices |
| xaus.com | updating gold and silver prices | the currencies you use for them |
| [FundFacts](https://fundfactsapi.com/privacy) | when Keely looks up a fund after your Yes, and when it searches for one | your key and the fund's ISIN or the search words, which it logs with your account. Not whether you hold it, or how much |
| European Central Bank | syncing or importing with other currencies than the euro | those currencies, and how far back your records go |
| Danmarks Statistik | estimating a Danish home's value | its region and type |
| GitHub | once a day, to see whether there is a new version, unless you switch it off at the bottom of Settings, and when you click *Look for updates* | nothing about you or your money. *Update now* also downloads the new version there |
| The AI provider you choose, and OpenRouter or OpenAI if you sort bookings with *Jev* or *OpenAI Decisions* | using an AI feature | merchant names, sample booking texts and totals; for insights and the chat also your income, spending, budget, goals, wealth, holdings and your own limits; in the chat also single bookings and trades, fund reports, and what you chose or wrote under "About me" and "Instructions for Keely". No account names or account numbers of yours, unless you write them there |
| OpenAI, if you choose *Continue with ChatGPT* | signing in, and again about every hour while you use AI | a random number for this installation and your sign-in. OpenAI also gives Keel your name, email address and picture; Keel keeps the email address and an account number, on your computer |
| OpenRouter, if you choose *Connect OpenRouter* | once, when you connect | your sign-in, on its own page. Keel gets a key made for it |

- **AI is off until you set it up.** With a local model on your computer, nothing goes to an AI provider. A booking text
  can contain names or numbers your bank wrote into it, and these are sent as they are.
- **Keely can search the web** through your AI provider, if you use ChatGPT, OpenRouter, Anthropic, OpenAI or Grok. The provider may pass the
  search to a search engine. Keel sends the question alone, without your data, and stops one with an amount or a long number in
  it. The AI writes the question and is told to leave you out of it, but Keel cannot check every word. You see each question
  in the steps above the answer. Switch it off under the chat or in Settings.
- **If you connect Claude or another AI app to Keel**, that app can read your bookings, accounts with their names,
  holdings, trades, budget, goals and regular payments, and passes what you ask about to its own provider.
- **Automatic syncing is off** until you switch it on.
- **Installing and updating** downloads Keel from GitHub and its building blocks from npm.

## Delete your data

- **One connection:** end it under **Settings** → **Accounts**. For a bank, Keel also asks Enable Banking to end the
  access; if that request fails, access ends on the date shown in Keel. Accounts and history stay in Keel until you
  delete them there.
- **Everything on your computer:** remove Keel, then delete the folder `~/.keel`, the entries named `keel` in your
  keychain, and the backups you made.
- **At a service:** delete your Enable Banking application, API keys or Parqet integration there. *Sign out* ends a ChatGPT sign-in; you can also disconnect Keel in ChatGPT's settings. For data a service
  holds about you, ask that service.

## Contact

The maintainer cannot see, correct or delete data in your Keel. For questions about this page,
write to [hello@keel-finance.app](mailto:hello@keel-finance.app), or
[open an issue](https://github.com/jonathantiedchen/keel/issues) without any personal data: issues can be read by
others. Your email address and message are used only to answer you and to improve Keel, and are deleted when you ask.
They pass through the email services on both sides. Please never send bank data. Report security problems [privately](SECURITY.md). GitHub handles what you write there under its own terms.

Changes to this page are listed in [its history](https://github.com/jonathantiedchen/keel/commits/main/PRIVACY.md).

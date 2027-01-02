# Changelog

What changed for people who use Keel, newest first. How to update: [Update, stop or remove](docs/update.md#update).

## 0.1.15 (2027-01-02)

- **Use your ChatGPT plan:** choose *Continue with ChatGPT* under **Settings** → **AI** and sign in. No key needed. OpenAI calls this a
  preview and decides which plans it works with. [More about it](https://keel-finance.app/docs/ai.html#set-it-up).
- **Connect OpenRouter with one click:** sign in there instead of copying a key. A limit of 5 dollars is filled in, and you can change it.
- **Grok and DeepSeek:** add your own API key under *Other ways*.
- **Clearer AI settings:** the model is inside the connection in use. What sorts your bookings is in the same place, says what it needs,
  and turns red if something is missing. *Categories* is now called *Categories & rules*.
- **Updating the Mac app:** with 0.1.12 or newer, choose *Update now* in Keel once the note appears, which can take a day, or click
  *Look for updates* (0.1.14). With an older version, [update it by hand](https://keel-finance.app/docs/update.html#update) once.
- **Going back** to 0.1.14 works without a copy of your data: the database does not change. ChatGPT, Grok and DeepSeek do not work there.

## 0.1.14 (2027-01-02)

- **Look for updates:** a button under **Settings** → **General** asks for a new version at once, instead of waiting for the daily look.
- **AI answers are not investment advice:** Keel asks you to confirm this once, before you set up AI. If you already use AI, Keely and
  *Analyse* ask once too. Sorting bookings goes on without it. [More about it](https://keel-finance.app/docs/ai.html#not-investment-advice).
- **Updating the Mac app:** with 0.1.12 or 0.1.13, choose *Update now* in Keel once the note appears, which can take a day. With an older
  version, [update it by hand](https://keel-finance.app/docs/update.html#update) once.
- **Going back** to 0.1.13 works without a copy of your data: the database does not change.

## 0.1.13 (2027-01-02)

- **Settings are sorted by topic:** General, Accounts, Import, Categories, AI and Backup. Each setting is one line, and longer forms open
  when you click them. Nothing was removed. Light and dark are under General. Whether an account is a bank or a broker cash account is in
  its ⋯ menu.
- **Questions and ideas:** *Send feedback* under **Settings** → **General** opens the new [contact page](https://keel-finance.app/contact.html).
- **Updating the Mac app:** with 0.1.12, choose *Update now* in Keel. With an older version, [update it by hand](docs/update.md#update) once.
- **Going back** to 0.1.12 works without a copy of your data: the database does not change.

## 0.1.12 (2027-01-02)

- **Keel tells you when there is a new version.** It asks GitHub once a day, sends nothing about you or your money, and shows a note in
  the sidebar. Switch it off at the bottom of Settings.
- **The Mac app updates with one click:** choose *Update now*. Keel checks that the download is really from Keel and restarts. If the new
  version does not start, the one before comes back. With the install line, the note shows the command to copy.
- **To get this version, update the Mac app by hand once more:** [how to](docs/update.md#update). The button works from the next version on.
- **Start Again** works when the Mac app says that Keel has stopped. Before, it could not start Keel again.
- **ChatGPT desktop app:** Settings shows how to let it read Keel with the plan you already have, as with Claude.
- **The website has moved** to [keel-finance.app](https://keel-finance.app).
- **Going back** to 0.1.11 works without a copy of your data: the database does not change.

## 0.1.11 (2027-01-01)

- **Keel for Mac as an app:** [download it](https://github.com/jonathantiedchen/keel/releases/latest/download/Keel.dmg), drag it into
  Applications and open it. No Terminal, Node.js or git needed. It runs Keel while it is open and has a small menu in the menu bar.
  macOS blocks the first start until you [allow it](docs/install.md#mac). It needs Apple silicon and macOS 13.5 or newer.
- **Changing from the install line:** open the app and choose *Replace*. Your data stays where it is. The install line still works.
- **Going back** to 0.1.10 works without a copy of your data: the database does not change.

## 0.1.10 (2027-01-01)

- **Try Keel on the website:** the [demo](https://keel-finance.app/demo/) runs in your browser with a year of sample data. Nothing
  to install, and nothing you enter leaves the page.
- **Funds are now a question for Keely.** The search and the reports on Holdings are gone. Ask in the chat, for example "How do two
  popular world ETFs compare?" *Inside your funds* stays on Holdings.
- **The FundFacts key** moved to Settings, under *Fund reports*. Your key and saved reports are kept.
- **Going back** to 0.1.9 works without a copy of your data: the database does not change.

## 0.1.9 (2026-12-30)

- **What your funds cost per year:** Insights shows it in money and in percent. Enter the cost of each fund, let Keely find it on the
  web, or take it from a saved fund report. You can set a limit for it under *Your own limits*.
- **Inside your funds:** with saved fund reports, Holdings shows how much you own of each company through all your funds together,
  plus shares you hold directly.
- **Going back** to 0.1.8 works without a copy of your data: the database does not change.

## 0.1.8 (2026-12-30)

- **Ask about any fund:** Keely looks up what a fund or ETF costs, how risky it is and what is in it, compares funds and finds
  similar ones. Ask in the chat, enter a name or ISIN under *Look up a fund* on Holdings, or open one of your positions.
- **Keely searches the web** for what your own data does not know, and links its sources. It works with Anthropic, OpenAI and
  OpenRouter, which charge a little for each search. Only the search question is sent. Switch it off under the chat or in Settings.
- **Full fund reports (optional):** with a free key from FundFacts, Holdings shows a report with cost, risk class, holdings and
  countries, and Keely works out how much two funds overlap. You get 5 lookups a month, and Keely asks before it uses one.
- **See what Keely is doing:** each step shows while it works, such as the bookings it searches or its web search, and stays above
  the answer.
- The *Ask Keely* button looks like the other buttons.
- **Going back** to 0.1.7 works without a copy of your data: the database does not change.

## 0.1.7 (2026-12-24)

- **Instructions for Keely:** say how Keely should answer or what it should always do, under *Instructions for Keely* in Settings.
- **About me** asks a few questions you answer by choosing, such as your household, how you feel about risk and what you plan. A note
  you wrote before stays. *What Keely reads* shows exactly what is sent.
- **Your own limits for investments:** set the most you want in one stock or in leveraged products, how much belongs in broad funds,
  or your cash reserve. Insights and Keely then go by your limits instead of the common targets. Open *Your own limits* on the
  Portfolio card.
- **Going back** to 0.1.6 works without a copy of your data: the database does not change.

## 0.1.6 (2026-12-24)

- **Automatic backups:** Keel can save a password-protected backup every day or every week, in a folder you choose. If one fails,
  "Needs you" on Overview tells you. Switch it on under *Backup and restore* in Settings.
- **Payments you expect:** enter a yearly insurance or a tax bill before Keel has seen it often enough to find it. It counts in the
  90-day forecast and in *Left to spend*, and stops counting when the booking arrives. Click *Add* next to *Regular payments* on
  Overview.
- **Your own categories:** add categories and rename the ones Keel comes with, under *Categories* in Settings, where the rules are
  too. Bookings, rules and budget lines stay with a renamed category.
- **Undo:** after accepting or rejecting category suggestions, one or all at once, *Undo* takes it back, with the categories you had
  set by hand. Connecting budget lines has *Undo* until you save.
- **Overview** starts with what matters today: what is left to spend and what needs you, then your net worth and the charts.
- **Narrow windows:** the menu opens with a button and shows every page, the budget chart fits, accounts are readable, and
  category suggestions are a list with *Accept* and *Reject* in view.
- **Sync all** shows which source it is at, then what each one brought. *Categorise now* shows how far it is.
- **Import** chooses the account your last file of this kind went into. Each account's ⋯ menu has *Import a file*.
- **Shorter pages:** one main button per card, and explanations behind the small *i*. Dates are in English everywhere.
- **Look and feel:** buttons and rows react the moment you press them, menus open from their button, and small text and labels
  are easier to read. On Overview, the period is chosen right above the charts it changes. Months and positions also open with
  the keyboard. If you ask your system for more contrast, Keel follows.
- **Going back** to 0.1.5 needs the copy of your data that Keel saves before this update, because the database changes.

## 0.1.5 (2026-12-23)

- **Overview:** *Left to spend until payday* shows what you can still spend before your next salary, after regular payments still
  due and money set aside for goals. Click it to see how it is worked out.
- **Keely** can propose changes to your budget and goals: a new amount for a budget line, a new line, a new target or a new
  goal. You see the old and the new amount, and nothing changes until you click *Yes*. Other months' budgets stay as they are.
- **About me:** a note in Settings that Keely reads with every question, such as your plans or how you like your answers. Only
  you can change or delete it. It is sent to your AI provider word for word.
- **Claude** can also read your budget, goals and regular payments when you connect it to Keel. It cannot change them.
- **Budget** asks before it saves over a change that was made elsewhere while you were editing.

## 0.1.4 (2026-12-23)

- **Overview:** "Needs you" also tells you when your forecast drops below zero, a budget line runs over, or a regular payment
  has a new price. It is worked out on your computer, without AI. × hides an item until it says something new.
- **Goals:** a goal can be a whole account, such as a savings account, and then always equals its balance. Part of an account
  works as before, and the goals you have stay as they are.
- **Holdings:** Keel warns you when Parqet is probably missing your newest trades. Parqet only fetches them when you start
  its sync there, so Keel could say "synced just now" while purchases were missing.
- **Keely** knows today's date and all your categories, so "last week" works. When a change it proposes cannot be made, Keel
  says so. Answers show tables and lists properly, and are no longer lost when you open another page.
- **Insights:** bonds and crypto are now kinds of their own, and emerging market funds count as broad funds. Bonds count
  towards the 70 % core, crypto towards the 20 % limit for themes and single stocks, so your ratings can change. Click
  *Analyse again* to update the text. You can keep working in Keel while it runs.
- **Hide amounts** now also hides the amounts under "What to do next" and in the changes Keely proposes.
- **Settings** said that dates are never sent to your AI provider. That was wrong: Keely sends the bookings and trades it
  looks up with their dates. The text now lists everything that is sent.
- **Installing** no longer needs Python or developer tools. Without them it failed. Packages can no longer run code of their
  own while Keel is being installed.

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

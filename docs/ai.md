# AI in Keel

AI is off until you add a key or a model. Accounts, budget, holdings, goals and plan work without it. With it, Keel can sort
your bookings, comment on your numbers and answer questions. The sums always come from Keel, not from the model.

## Set it up

Open **Settings** → *AI* and choose one:

- **A key** from Anthropic, OpenAI, Google Gemini or OpenRouter. You pay that provider for what you use. Keel stores the key in
  the encrypted database and shows its last four characters. *Test* tries it with a tiny request.
- **A model on your own computer**, through Ollama or LM Studio. No key, and nothing you ask leaves the computer. Keel accepts
  only addresses on this computer. Choose a model that follows JSON schemas well, for example:

```bash
ollama pull qwen3:8b
```

- **Your Claude subscription**, without a key in Keel. That works the other way round: Claude reads Keel. See
  [Use Claude with Keel](claude.md).

Nothing is sent until you use a feature, unless you switch on *Run after each sync or import*.

## Sort bookings

*Categorise now* in **Transactions** or **Review** goes through your open bookings, shop by shop:

1. Your rules.
2. Shops you sorted by hand before, if you used the same category at least 80 % of the time.
3. The card code your bank sends with card payments.
4. A decision model that picks one of your categories and says how sure it is. From 90 % on, Keel applies it. You can change that
   limit.
5. A second opinion from the chat model, if you set one up. If both agree, Keel applies it.
6. You. The rest waits in **Review**.

The first three run without AI. Whatever Keel applies by itself is marked *auto* and can be undone. If you use only a chat model,
it never applies anything by itself. Each shop is asked about once.

## Analyse your insights

*Analyse* on the **Insights** page writes a short verdict for each card and the one or two changes that would help most. It uses
the figures Keel worked out. It talks about kinds of products, never about buying or selling a particular one, and it is not
financial advice.

## Ask Keely

The chat next to **Insights** knows the same figures and can look things up: bookings, trades, months, rules, budget and
goals. It only reads.

Keely can also propose a change to a category, a rule, a transfer, a budget line or a goal. You see the old and the new value,
and nothing changes until you click *Yes*. If the value changed in the meantime, Keel refuses. A budget change is for one
month; the others stay as they are.

## About me

Tell Keely about yourself under **Settings** → *About me*. Choose from lists: your household, your work, how you feel about risk,
and what you plan and when, such as a home or a longer trip. *Anything else* takes up to 2,000 characters of your own words.
Every field can stay empty. *What Keely reads* shows what you saved, word for word.

## Instructions for Keely

Say how Keely should answer, or what it should always do, such as "Keep answers short" or "Explain investing terms". It follows
them in every chat until you change or delete them. They cannot change your figures, and Keely still asks before every change
and does not tell you to buy or sell a particular product.

Both go to your AI provider with every question to Keely, and with nothing else. Only you can change or delete them.

## What is sent

| Feature | What the provider gets |
|---|---|
| Sorting | Shop names, up to three booking texts for each, counts and totals |
| Insights | Income, spending, budget, goals, wealth, holdings and your own limits |
| Keely | The same, your category names, today's date, the bookings and trades it looks up with their dates, and what you wrote under *About me* and *Instructions for Keely* |
| Never | Your account names and account numbers, unless you write them there |

A booking text goes out as your bank wrote it, so a name in it is sent too. *AI activity* in **Settings** lists every request:
which feature, which model and how long it took.

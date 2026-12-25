# AI in Keel

AI can sort your bookings, explain your numbers and answer questions. It is off until you set it up, and everything else in Keel
works without it.

## Set it up

Open **Settings** → *AI* and choose one:

| Choose | Good to know |
|---|---|
| A key from Anthropic, OpenAI, Google Gemini or OpenRouter | You pay the provider for what you use |
| A model on your computer, with Ollama or LM Studio | Free, and nothing leaves your computer |

Already pay for Claude? You can [use it without a key](#use-claude-with-keel).

## Sort bookings

Click *Categorise now* in **Transactions**. Keel applies what it is sure about and marks it *auto*. The rest waits for you in
**Review**, and you can undo everything.

## Ask Keely

Keely is the chat next to **Insights**. Ask things like "Where am I spending more?" or "When can I afford the trip?"

Keely can also suggest a change, such as a new category or a different budget. Nothing changes until you click *Yes*.

*Analyse*, on the same page, sums up your insights and the one or two changes that would help most.

## Ask about funds

Ask "Compare my two world ETFs" or "Which funds are similar to this one?" Keely shows cost, risk and index side by side, and how
much the funds have in common.

- It uses the reports from [Look up a fund](holdings.md#look-up-a-fund), so add a FundFacts key there first.
- When a report is missing, Keely asks before it uses one of your lookups. Then it goes on by itself.
- Often only a fund's ten largest holdings are known, so the overlap is a minimum.

## Let Keely search the web

For what neither your data nor the fund reports know, Keely can search the web. Switch on **Settings** → *Let Keely search the
web*. The numbers in the answer link to the pages it used. Open them to check a figure: pages can be old or wrong.

- It works with Anthropic, OpenAI and OpenRouter, not with Google Gemini or a local model.
- Your provider charges a little for each search.
- Only Keely's question goes into the search. Keel stops questions with amounts or long numbers, and shows each one under the
  answer.

## Make it personal

Both are in **Settings**, and both are optional:

- **About me:** your household, your work and your plans, so the answers fit you.
- **Instructions for Keely:** how it should answer, such as "Keep it short".

## What is sent

Nothing, until you use one of these or switch on *Run after each sync or import*.

| Feature | What your AI provider gets |
|---|---|
| Sorting | Shop names, some booking texts, counts and totals |
| Analyse | Income, spending, budget, goals, wealth, holdings and your own limits |
| Keely | The same, the bookings, trades and fund reports it looks up, and what you wrote about yourself |
| Web search, if switched on | Keely's question alone, which may go on to a search engine |
| Never | Your account names and numbers, unless you write them yourself |

A booking text is sent as your bank wrote it, so it can contain a person's name. *AI activity* in **Settings** lists every request.

The sums always come from Keel, not from the AI. It does not tell you to buy or sell a particular investment.

## Use Claude with Keel

Claude can read Keel with your own subscription. Then ask it about your money, or say "categorise my uncategorised bookings in
Keel". It can only read and add suggestions to **Review**.

- **Claude Desktop:** open **Settings** → *Use your Claude subscription* in Keel and copy the text. In Claude, open Settings →
  Developer → Edit Config, paste it and restart.
- **Claude Code:** run this line.

```bash
claude mcp add keel -- node ~/.local/share/keel/src/mcp/main.ts
```

This way Claude also sees your account names.

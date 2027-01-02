# AI in Keel

AI can sort your bookings, explain your numbers and answer questions. It is off until you set it up, and everything else in Keel
works without it.

## Set it up

Open **Settings** → **AI** and choose one:

| Choose | Good to know |
|---|---|
| **Continue with ChatGPT** | Uses the ChatGPT plan you already have. No key needed |
| **Connect OpenRouter** | One account for Claude, Gemini, Grok, DeepSeek and more. You pay for what you use |
| A key from Anthropic, OpenAI, Google Gemini, Grok or DeepSeek | You pay the provider for what you use. Under *Other ways* |
| A model on your computer, with Ollama or LM Studio | Free, and nothing leaves your computer. Under *Other ways* |

Before you start, Keel asks you to confirm that [AI answers are not investment advice](#not-investment-advice).

The first two open a sign-in page. Sign in, allow Keel, and you are done.

- **ChatGPT:** what you do with AI in Keel counts towards your plan. In ChatGPT, under Settings → Usage, you can see how much and set
  a weekly limit for Keel. OpenAI decides which plans it works with.
- **OpenRouter:** a limit of 5 dollars is filled in for you. Change it before you agree, or later at OpenRouter. Keel starts with a
  small, cheap model.
- **DeepSeek:** its privacy policy says it stores personal data in China.

Which models you can choose depends on the way you connect. *Model* is inside the one in use.

Anthropic does not allow other apps to use a Claude plan. You can [ask about Keel in the Claude app](#use-claude-or-chatgpt) instead.

## Sort bookings

Click *Categorise now* in **Transactions**. Keel applies what it is sure about and marks it *auto*. The rest waits for you in
**Review**, and you can undo everything.

Under **Settings** → **AI** → *For sorting your bookings* you choose what sorts them:

| Choose | Needs | What happens |
|---|---|---|
| The AI you connected | Any connection, such as your ChatGPT plan | It suggests, and you confirm each one |
| Jev by TypeSafe | OpenRouter | Sure answers are applied, the rest wait |
| OpenAI Decisions | An OpenAI API key. A ChatGPT plan does not cover it | Sure answers are applied, the rest wait |

If your choice is red, something is missing, and sorting with AI does not work yet. Add it right there: the AI you use for Keely and
*Insights* stays the same.

## Ask Keely

Keely is the chat next to **Insights**. Ask things like "Where am I spending more?" or "When can I afford the trip?"

While Keely works, you see each step, such as the bookings it searches. Afterwards, click the line above the answer to see the
steps again.

Keely can also suggest a change, such as a new category or a different budget. Nothing changes until you click *Yes*.

*Analyse*, on the same page, sums up your insights and the one or two changes that would help most.

## Ask about funds

Ask "Compare my two world ETFs" or "Which funds are similar to this one?" Keely looks up cost, risk and index on the web and shows
the funds side by side.

Ask "What do my funds cost?" and Keely can save each cost for [Insights](insights.md#what-your-funds-cost), after you click *Yes*.

Keely describes funds. It does not tell you which one to buy.

### Full fund reports

Optional: FundFacts is a separate service that reads the fund companies' documents. With its key, Keely works from full reports. It
can also tell you how much two funds overlap, and how much you own of one company [through all of them](holdings.md#inside-your-funds).

1. Create a free account at [FundFacts](https://fundfactsapi.com/pricing) and copy your key.
2. In Keel, open **Settings** → **AI** → *Fund reports*, paste the key and click **Save key**.
3. Ask Keely about a fund. It asks before it uses one of your lookups.

- The free account has 5 lookups a month. Keel saves every report. After 30 days Keely can get a newer one, which uses a lookup.
- A fund nobody looked up lately can take three minutes.
- Often only the ten largest holdings are listed.
- If the report and the official documents differ, the official documents count.

## Not investment advice

AI can make mistakes, even when an answer sounds certain or fits your situation. Don't rely on it when you decide about investing
money: check the facts yourself, or ask a licensed adviser. This also goes for *Analyse* and for Claude or ChatGPT with your Keel
data.

What you do with your money is your own decision. As far as the law allows, Keel is not liable for losses from it. See the
[terms](../TERMS.md).

## Web search

Keely searches the web for public facts your own data does not have. The numbers in the answer link to the pages it used. Open
them to check a figure: pages can be old or wrong.

- It works with ChatGPT, OpenRouter, Anthropic, OpenAI and Grok, not with Google Gemini, DeepSeek or a local model.
- Your provider charges a little for each search. With ChatGPT it counts towards your plan.
- Only Keely's question goes into the search. Keel stops questions with amounts or long numbers, and shows each one in
  the steps above the answer.
- To switch it off, use *Search the web* under the chat, or **Settings** → **AI** → *Search the web*.

## Make it personal

Both are in **Settings** → **AI**, and both are optional:

- **About me:** your household, your work and your plans, so the answers fit you.
- **Instructions for Keely:** how it should answer, such as "Keep it short".

## What is sent

Nothing, until you use one of these or switch on *Categorise after each sync or import*.

| Feature | What your AI provider gets |
|---|---|
| Sorting | Shop names, some booking texts, counts and totals |
| Analyse | Income, spending, budget, goals, wealth, holdings and your own limits |
| Keely | The same, the bookings, trades and fund reports it looks up, and what you wrote about yourself |
| Web search, unless switched off | Keely's question alone, which may go on to a search engine |
| Never | Your account names and numbers, unless you write them yourself |

A booking text is sent as your bank wrote it, so it can contain a person's name. **Settings** → **AI** → *AI activity* lists every request.

The sums always come from Keel, not from the AI. It does not tell you to buy or sell a particular investment.

## Use Claude or ChatGPT

Their desktop apps can read Keel through MCP, a standard way to connect AI apps, with the plan you already have. Then ask about your
money, or say "categorise my uncategorised bookings in Keel". They can only read and add suggestions to **Review**.

- **Claude Desktop:** open **Settings** → **AI** → *Ask in the Claude or ChatGPT app* in Keel and copy the text. In Claude, open Settings →
  Developer → Edit Config, paste it and restart.
- **ChatGPT desktop app:** copy the text for ChatGPT from the same place in Keel, add it to the file `~/.codex/config.toml` and restart.
- **Claude Code:** run this line.

```bash
claude mcp add keel -- node ~/.local/share/keel/src/mcp/main.ts
```

What they read goes to Anthropic or OpenAI, and includes your account names. ChatGPT on the web or the phone cannot reach Keel,
because Keel answers only to your own computer.

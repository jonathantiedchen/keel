# AI in Keel

AI is optional: Keel works without it. There are two ways to use it, an [API key or a local model](#in-keel-api-key-or-local-model)
inside Keel, or [your Claude subscription](#use-your-claude-subscription-claude-desktop-claude-code-or-any-mcp-client).

## In Keel: API key or local model

**Settings** → *AI*: pick a provider (Anthropic, OpenAI, Google Gemini or OpenRouter), add its API key and choose a
model from the list that key can use. Each provider keeps its own key and model. Or pick **Local model (Ollama, LM
Studio)**: no key, Keel talks to the server on this computer (default `http://127.0.0.1:11434/v1`; only addresses on this
computer are accepted), so no booking text leaves it. Pull a model that follows JSON schemas well, e.g. `ollama pull qwen3:8b`. That one key powers every AI feature in
Keel; *Test* checks it with a tiny request. The key is stored inside
the encrypted database and only shown as its last four characters. Nothing is sent until you use a feature, unless you
switch on *Run after each sync or import*.

**Categorise with AI** (Transactions): groups your uncategorised bookings by merchant and runs them through a pipeline,
cheapest first: rules, then merchants you categorised by hand before, then a decision model (Jev via OpenRouter, or
OpenAI Decisions) that picks one of your categories with a confidence. Answers above your threshold (Settings → AI →
Categorisation, default 90%) are applied as rules marked *auto* and can be undone. When a chat model is set up, the
rest get its second opinion: if both models pick the same category it is applied too; otherwise it waits for review.
Reference numbers in merchant names are ignored when grouping, and money in can be a refund of an expense category. Merchants nothing could place are not asked about again. With *Run after
each sync or import* switched on this happens automatically; otherwise use *Categorise now*. Accepting creates a rule,
so each merchant is asked about once. Sent: merchant names, up to three
sample texts, counts and totals per merchant. No account names, account numbers or dates.

**Insights** (its own page): is your money split and invested sensibly? Always the current picture (the six months up
to the last finished one), as ratios against common rules of thumb, computed by Keel and marked on track, close, off
target or unclear:
- *Your income split* (50/30/20): a typical month's income (the median, so one-off inflows do not distort it)
  split into needs (Housing, Groceries, Insurance, Transport, Health), wants (Dining out, Leisure, Shopping, Travel,
  Subscriptions, Gifts, Other expenses), unsorted spending and what is left to save, adding up to 100 %. Targets: needs
  up to 50 %, wants up to 30 %, saving at least 20 %, housing up to 30 %. *Details* lists each part's
  categories per month. Rent paid through a transfer is taken from your budget plan.
- *Safety net*: emergency fund (or cash) in months of needs, 3 to 6; at least 10 % of income invested.
- *Portfolio*: holdings classified by name as broad index funds, bonds and money market, themes, single stocks, crypto,
  leveraged products, commodities or private markets; core of about 70 % in broad index funds and bonds, leverage up to
  5 %, themes, single stocks and crypto up to about 20 %, no single stock over 10 %.

*Analyse* asks your chat model for a verdict per card (a headline, at most two points, each a judgement with its
reason, and one concrete step using amounts Keel computed, such as the monthly saving that closes the emergency-fund gap) and the one or two most valuable changes. It builds on Keel's checks instead of recomputing, may give general
guidance about kinds of products, and never tells you to buy or sell a specific security. These are rules of thumb, not
personal financial advice.

**Ask Keely** (Insights): a chat that knows the same facts and may look things up, read-only, in up to six
steps: bookings by text and dates (with totals computed by Keel), trades, and any month's summary. It can propose changes
to categories, rules, transfer links, budget lines and goals; nothing changes until you click *Yes*. For the budget it can
change the amount of a line or add one, each in one month; other months stay as they are, and a month without a saved
budget starts as a copy of your latest earlier one. For goals it can change the target or add a goal, whose account you
pick yourself. Old and new amounts are shown, and a proposal is refused when the amount has changed since. Each question sends today's date, your category names, the facts above and
the bookings and trades it looks up, with their dates; no account names or account numbers.

**About me** (Settings): a note of up to 2,000 characters for Keely, such as your plans or how you like your answers. It
goes to your AI provider word for word with every question to Keely, and with nothing else. It is kept in the encrypted
database and in your backups. Only you can change or delete it; Keely cannot.

## Use your Claude subscription (Claude Desktop, Claude Code or any MCP client)

Keel's MCP server lets Claude read your ledger on your own Pro or Max plan, with no API key in Keel. **Settings → Use your
Claude subscription** shows the exact command and config for this computer (absolute paths to Node and this checkout):

```bash
claude mcp add keel -- node /absolute/path/to/keel/src/mcp/main.ts
```

For Claude Desktop: Settings → Developer → Edit Config, add the `keel` entry to `claude_desktop_config.json`, restart.

Tools: `list_accounts`, `list_categories`, `search_transactions`, `cash_flow_summary`, `list_holdings`, `list_trades`,
`trading_activity`, `portfolio_summary`, `list_physical_assets`, `list_uncategorised_merchants`, `suggest_categories`.
The server opens the database with `query_only` on. The one exception is `suggest_categories`: it adds suggestions to
**Review**, checked like an AI model's (no transfer categories, no income for money out, only merchants still open),
and never applies them; accepting one in Keel creates the rule. So "categorise my uncategorised bookings in Keel" works
on your subscription. Whatever the client is, the data you ask about goes to that client's model provider.

Why not a "sign in with Claude" button: Anthropic does not allow other apps to offer a Claude.ai login or use a Pro or
Max plan for their requests. ChatGPT can only reach MCP servers on the internet, which would mean exposing your ledger,
so it is not offered.

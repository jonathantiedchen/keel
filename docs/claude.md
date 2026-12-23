# Use Claude with Keel

Keel comes with an MCP server, a standard way for AI apps to read from other programs. Claude can then read your ledger on your
own subscription, without an API key in Keel. Other apps that speak MCP work too.

## Claude Code

```bash
claude mcp add keel -- node ~/.local/share/keel/src/mcp/main.ts
```

## Claude Desktop

Open **Settings** → *Use your Claude subscription* in Keel and copy the text. In Claude Desktop, open Settings → Developer →
Edit Config, paste it into `claude_desktop_config.json`, and restart.

## What it can do

| Tool | What it returns |
|---|---|
| `list_accounts` | Accounts and how many bookings each has |
| `list_categories` | Your categories |
| `search_transactions` | Bookings by date, account, category or text |
| `cash_flow_summary` | Income, spending and investing per month |
| `list_holdings` | What you hold, what it cost and what it is worth |
| `portfolio_summary` | Value, gains and dividends in total |
| `list_trades` | Single trades |
| `trading_activity` | Buys, sales and fees per month |
| `list_physical_assets` | Gold and silver |
| `budget` | One month's budget, planned against actual, line by line |
| `list_goals` | Your open goals: target, what is put aside, the account and the pace |
| `list_regular_payments` | Subscriptions, fixed costs and regular income |
| `list_uncategorised_merchants` | Shops without a category |
| `suggest_categories` | Adds suggestions to **Review**. Nothing is applied until you accept it |

The server opens the database read-only, and `suggest_categories` is the one exception. So "categorise my uncategorised bookings
in Keel" works, and you still have the last word. Budget, goals and regular payments show the same figures as the app. A month
without a saved budget says so; Claude never gets the example budget.

## What you share

What you ask about goes to the provider of the app you use. Unlike the AI inside Keel, this includes your **account names**.

ChatGPT can only reach servers on the internet. That would mean putting your ledger there, so Keel does not offer it.

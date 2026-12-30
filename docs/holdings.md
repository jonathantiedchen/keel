# Holdings

Funds, shares, coins and metals side by side: what you paid, what they are worth and how big a part each one is.

![Keel's allocation: a ring with every holding and its share](../site/img/holdings.webp)

| Figure | What it is |
|---|---|
| Value | The latest price from your last sync |
| Cost | What you paid for what you still have, fees included |
| Realised | Profit or loss on what you sold |
| Total return | All gains and dividends together, before tax |
| Today | The change since the last close |

Click a position to see its trades. *Show closed* brings back what you sold.

## Look up a fund

Enter the name or ISIN of a fund or ETF under *Look up a fund* and click **Ask Keely**. Or open a position and click **Look up this
fund**. Keely finds what it costs, how risky it is and what is in it, and links the pages it used.

This needs [AI](ai.md#set-it-up) with web search. Keel describes funds. It does not tell you which one to buy.

### Full reports with FundFacts

Optional: FundFacts is a separate service that reads the fund companies' documents. With its key, Holdings shows a full report with
links to the official documents.

1. Create a free account at [FundFacts](https://fundfactsapi.com/pricing) and copy your key.
2. In Keel, open **Holdings** → *Look up a fund* → *Add full reports with FundFacts*, paste the key and click **Save key**.
3. Enter the fund's ISIN, or open a position and click **Look up this fund**.

- The free account has 5 lookups a month. Keel saves every report, so opening one again is free. *Update* uses a lookup.
- A fund nobody looked up lately can take three minutes.
- Often only the ten largest holdings are listed.
- If the report and the official documents differ, the official documents count.

### Inside your funds

Two funds often hold the same companies. With at least one saved report of a fund you hold, Holdings shows how much you own of each
company through all your funds together, plus shares you hold directly.

- Each figure is a minimum, because funds list only their largest holdings. The card says how much of your funds is listed.
- Funds without a saved report are left out and named below the list.

## If something looks wrong

- **A trade is missing:** [refresh Parqet first](brokers.md#after-you-trade), then sync Keel.
- **A position says *check*:** it had a split, swap or transfer. Compare the number of shares with your broker.
- **There is no current price:** holdings from a [file](files.md#trades) show only what you paid.

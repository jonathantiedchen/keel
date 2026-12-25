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

*Look up a fund* shows what a fund or ETF costs per year, its risk class, its strategy and what is in it, with links to the
official documents. It works for funds you hold and for any other European fund.

1. Create a free account at [FundFacts](https://fundfactsapi.com/pricing) and copy your key.
2. In Keel, open **Holdings** → *Look up a fund*, paste the key and click **Save key**.
3. Enter the fund's ISIN, or open a position and click **Look up this fund**.

- The free account has 5 lookups a month. Keel saves every report, so opening one again is free. *Update* uses a lookup.
- A fund nobody looked up lately can take three minutes.
- Often only the ten largest holdings are listed.
- FundFacts is a separate service that reads the fund companies' documents. If they differ, the official documents count.
- Keel describes funds. It does not tell you which one to buy.
- To compare funds or find similar ones, [ask Keely](ai.md#ask-about-funds).

## If something looks wrong

- **A trade is missing:** [refresh Parqet first](brokers.md#after-you-trade), then sync Keel.
- **A position says *check*:** it had a split, swap or transfer. Compare the number of shares with your broker.
- **There is no current price:** holdings from a [file](files.md#trades) show only what you paid.

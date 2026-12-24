# Brokers, crypto and wallets

See what you own at each broker and exchange. Start at **Settings** → **Accounts** → *Broker, exchange or wallet*.

| Where you invest | How to connect |
|---|---|
| Trade Republic, Scalable Capital, comdirect, Consorsbank, DKB, ING, flatex, finanzen.net zero, Sparkasse | [Parqet](#parqet) |
| Trading 212, eToro, Kraken, Coinbase, Binance, Bitpanda | [A read-only key](#read-only-keys) |
| Bitcoin or Ethereum wallet | [Its public address](#wallets) |
| Anywhere else | [A CSV file](files.md#trades) |

## Parqet

[Parqet](https://parqet.com) reads your broker, and Keel reads Parqet. Keel never sees your passwords, but Parqet keeps a copy of
your portfolio on its servers.

1. In the Parqet app, connect your broker with **Autosync**.
2. At [developer.parqet.com](https://developer.parqet.com) → Console → Integrations, create an integration with only the **read**
   scope and the redirect URL `http://localhost:4319/parqet/callback`.
3. In Keel, pick your broker, paste the client ID, click **Save**, then **Connect Parqet**.

### After you trade

Parqet looks for new trades only when you ask it to:

1. In Parqet, open the portfolio and click **Refresh**. For Trade Republic and Scalable Capital use the web, for the others the
   phone app.
2. In Keel, click **Sync all**.

## Read-only keys

Create a key that can only read, paste it into Keel and click **Connect**.

| Provider | Where to create it | What to allow |
|---|---|---|
| Trading 212 | Settings → API, Invest or Stocks ISA | Only reading: account, portfolio, history |
| eToro | Settings → Trading → API Key Management, Real | **Read** |
| Kraken | Settings → API | Only *Query funds* |
| Coinbase | portal.cdp.coinbase.com, Secret API key, **ECDSA** | *View* |
| Binance | API Management | Only *Enable Reading* |
| Bitpanda | Settings → API Key | Balance and Trade history |

Compare the first sync with the provider's app. Not every kind of account is tested yet.

## Wallets

Paste the public addresses of your Bitcoin or Ethereum wallet. **Never enter a seed or a private key.** Extended public keys
(xpub) do not work.

## Not covered yet

- XTB
- Short and leveraged positions at eToro, which count as cash
- Tokens on Ethereum
- Stocks and metals at Bitpanda

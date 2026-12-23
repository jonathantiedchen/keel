# Brokers, crypto and wallets

Open banking covers cash accounts, not what you own at a broker. For that, Keel has three ways:

| Where you invest | How |
|---|---|
| Trade Republic, Scalable Capital, comdirect, Consorsbank, DKB, ING, flatex, finanzen.net zero, Sparkasse | [Parqet](#parqet) |
| Trading 212, eToro, Kraken, Coinbase, Binance, Bitpanda | [A key that can only read](#read-only-keys) |
| A Bitcoin or Ethereum wallet | [Its public address](#read-only-keys) |
| Anywhere else | [A CSV file](files.md#trades) |

All of them start at **Settings** → **Accounts** → *Broker, exchange or wallet*.

## Parqet

[Parqet](https://parqet.com) connects to many brokers and has an official way for other apps to read that data. Keel asks it
only for read access and never sees your broker or Parqet password. The price of this route is that Parqet keeps a copy of
your portfolio on its servers.

1. In the Parqet app, connect your broker with **Autosync**.
2. At [developer.parqet.com](https://developer.parqet.com) → Console → Integrations, create an integration with the **read**
   scope only and the redirect URL `http://localhost:4319/parqet/callback`. It stays private to your account.
3. In Keel, pick your broker, paste the client ID, **Save**, then **Connect Parqet** and approve.

Each Parqet portfolio becomes an account with its trades, the value of every holding today and how it moved since the last
close.

### After you trade

Parqet fetches new trades only when you start it, and Keel cannot do that for you:

1. In Parqet, open the portfolio and click **Refresh**. For Trade Republic and Scalable Capital this works on the web, for
   the others in the phone app.
2. In Keel, click **Sync all**.

If the broker's cash account is connected too, Keel notices when a payment has no matching trade and says that your holdings
are probably incomplete.

## Read-only keys

Pick the provider, paste the key, **Connect**. The first sync checks the key. Only one that works is kept, inside the
encrypted database, and Keel shows its last four characters.

| Provider | What Keel reads | Key to create |
|---|---|---|
| Trading 212 | cash, positions, filled orders, dividends | Settings → API, Invest or Stocks ISA; only read permissions: account, portfolio, history |
| eToro | cash and positions | Settings → Trading → API Key Management, Real, **Read** |
| Kraken | balances, staked and earning ones too | Settings → API, only *Query funds* |
| Coinbase | balances, available and on hold | portal.cdp.coinbase.com, Secret API key, **ECDSA**, *View* |
| Binance | spot and Simple Earn balances | API Management, only *Enable Reading* |
| Bitpanda | crypto and money wallets | Settings → API Key, scopes Balance and Trade history |
| Bitcoin wallet | the balance of the addresses you paste | none: public addresses, never a seed or private key |
| Ethereum wallet | the ether on the addresses you paste | none |

Trades the provider lists are stored as they are. Then every position is **corrected to the count the provider holds**, so a
short history, staking rewards and splits still add up. What arrives that way is taken in at today's value, so it shows no
gain it never made.

Coins are valued at Coinbase's public price in the currency you choose. The same coin in two places is added up.

These connections follow each provider's documentation. They are not tested with every kind of real account yet, so compare
the first sync with the provider's own app.

## Not covered

- XTB, which closed its API in March 2025. It exports Excel files, and Keel does not read those yet.
- Short and leveraged positions at eToro. They count as cash.
- Tokens on Ethereum, and stocks and metals at Bitpanda.
- An extended public key (xpub). Paste the addresses instead.

Trading 212 is slow on the first sync, because it allows 20 pages a minute. After that Keel fetches only what is new.

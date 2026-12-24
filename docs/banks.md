# Banks

Keel connects to N26, the Trade Republic cash account, PayPal and most EU banks. You sign in at your bank, so Keel never sees your
password.

The connection runs through [Enable Banking](https://enablebanking.com), where you need your own access. It is for personal use;
check its [current terms](https://enablebanking.com/terms/) for costs.

## Connect your first bank

1. Open **Settings** → **Accounts** → *Bank account* and enter your email.
2. Click the link Enable Banking sends you, on this computer and within 30 minutes.
3. In Enable Banking's control panel, choose **Activate by linking accounts** and link **every** account you want in Keel. An
   account you don't link never arrives.
4. Back in Keel, pick the same country and bank, then **Connect**. PayPal can be under Luxembourg.
5. Sign in at your bank. Keel fetches the longest history it gives.

For the next bank, start at step 3.

## Keep it up to date

- **Sync all** fetches what is new. *Sync automatically* does it for you while Keel runs.
- New payments arrive once your bank has booked them, often a day or two later.
- Access runs out, after 180 days at N26 and 90 at Trade Republic. Choose *Sign in again* in the ⋯ menu to renew it.

## The ⋯ menu

| Choose | What happens |
|---|---|
| *Fetch full history* | Gets older bookings, as far back as the bank allows |
| *Exclude* | The account counts nowhere, but keeps syncing. *Include* brings it back |
| *Remove connection* | Keel stops reading the bank. Accounts and history stay |
| *Delete* | Deletes the account and its bookings. Remove the connection first, or the next sync brings it back |

## If the guided setup fails

1. At enablebanking.com, create a **Production** application with the redirect URL `http://127.0.0.1:4319/eb/callback`. Where it
   asks for privacy and terms addresses, use Keel's [privacy](../PRIVACY.md) and [terms](../TERMS.md) pages.
2. Keep the `.pem` key file you get, and link your accounts in the control panel.
3. In Keel, choose *Bank account* → *Set it up by hand instead*, pick the key file and click **Test and save**.
4. Go on with step 4 above.

## If the address has to start with https

Use `https://127.0.0.1:4319/eb/callback` at Enable Banking and in Keel. After the bank sign-in your browser warns about
`127.0.0.1`. That is Keel on your own computer, so you can continue. If you can't, copy the page's address into the box Keel
shows.

Never ignore such a warning on your bank's own pages.

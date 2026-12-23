# Banks

Keel reads N26, the Trade Republic cash account, PayPal and most EU banks through [Enable Banking](https://enablebanking.com).
It uses the EU's open banking rules (PSD2), so you sign in at your bank and Keel never sees your password.

You need your own access at Enable Banking. It allows personal, non-commercial use for your own accounts. Check its
[current terms](https://enablebanking.com/terms/) for costs.

## Connect a bank

1. Open **Settings** → **Accounts** → *Bank account* and enter your email.
2. Enable Banking sends you a sign-in link. Click it on this computer within 30 minutes. Keel then creates your own
   application there. Its key is made on your computer and stays in the encrypted database.
3. In Enable Banking's control panel, choose **Activate by linking accounts**. Link **every** account you want in Keel. An
   account that is not linked never arrives, even if you sign in to its bank.
4. Back in Keel, pick your country and bank, then **Connect**. Choose the country you linked the bank under. PayPal, for
   example, can be under Luxembourg.
5. Sign in at your bank in the new tab. Keel stays open, adds the accounts and fetches the longest history the bank gives.

For the next bank you only need steps 3 to 5.

## Set it up by hand

The guided way uses the calls of Enable Banking's own command-line tool, which are not part of its documented API. If it
stops working, do it yourself:

1. Sign up at enablebanking.com and create a **Production** application with the redirect URL
   `http://127.0.0.1:4319/eb/callback`. For the privacy and terms addresses, use Keel's [privacy](../PRIVACY.md) and
   [terms](../TERMS.md) pages. Keep the private key file, `<application id>.pem`.
2. Activate the application by linking your own accounts in the control panel.
3. In Keel, open **Settings** → **Accounts** → *Bank account* → *Set it up by hand instead*. Choose the key file and click
   **Test and save**. Keel asks Enable Banking whether the application works, and saves it only then.
4. Go on with step 4 above.

## If the address has to start with https

Enable Banking may refuse an `http://` redirect URL. Then register `https://127.0.0.1:4319/eb/callback` and enter the same
in Keel.

After the bank sign-in your browser warns that the connection to `127.0.0.1` is not private. Keel makes its own certificate
for that page, and no authority has signed it. It is Keel on your own computer, so continue. If your browser does not let
you, copy the page's address and paste it into the box Keel shows.

Do this only for `127.0.0.1`, never for a warning on your bank's pages. The certificate needs `openssl`, which macOS and most
Linux systems include. On Windows without it, use the copied address.

## What a sync does

- The first one fetches the longest history your bank gives. Each later one reads the last ten days again, to catch
  corrections.
- Only booked transactions arrive. Pending ones follow once they are booked, often a day or two later.
- **Sync all** runs every bank, broker, exchange and wallet, then prices and exchange rates. You see which one it is at, and
  afterwards what each brought or why it failed.
- *Sync automatically* is off at first. You can set it to every 6 or 12 hours or once a day, and it works while Keel runs.
  Banks allow about four reads a day without you, so 6 hours is the shortest.
- To get older bookings, use *Fetch full history* in the ⋯ menu next to the bank. The bank decides how far back it goes.

Keel recognises a booking by the bank's own reference, so nothing arrives twice. Where there is none, it uses date, amount,
names and text, and counts identical ones. Two coffees on one day stay two coffees.

## Renew the access

Banks limit how long an app may read: 180 days at N26, 90 at Trade Republic. Keel shows the date next to the bank. To renew,
choose *Sign in again* in the ⋯ menu. The accounts and their history stay.

## Leave an account out, or remove it

| In the ⋯ menu | What happens |
|---|---|
| *Rename* | Only the name in Keel changes |
| *Exclude* | The account no longer counts in any total, list, chart or the chat. It keeps syncing, and *Include* brings it back |
| *Delete* | The account and its bookings are deleted. The next sync can bring a connected one back, so remove the connection first |
| *Remove connection* | Keel can no longer read the bank. The accounts and history stay |

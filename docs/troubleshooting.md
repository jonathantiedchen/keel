# When something doesn't work

## Keel does not open

Look at the end of the log. Keel writes there in one sentence why it could not start.

```bash
tail -n 20 ~/.keel/keel.log
```

Then start it again:

```bash
launchctl kickstart -k gui/$(id -u)/app.keel
```

On Linux and Windows the reason is in the window where you ran `npm start`.

## Port 4319 is already in use

Keel may be running already, so open `http://127.0.0.1:4319` first. If another program uses the port, stop that one.

## Keel needs Node.js 24 or newer

You have an older version, or none. On a Mac run `brew install node`, or take the installer from
[nodejs.org](https://nodejs.org). Then run the install line again.

## Keel cannot use this computer's keychain

On a Mac, unlock your keychain and start Keel again. On Linux, start GNOME Keyring, KWallet or KeePassXC and unlock it first.

## The keychain has no key for the existing database

The file cannot be opened without its key. Don't delete it. [Restore your backup](backups.md#if-the-keychain-has-lost-the-key)
into a new folder.

## The database is newer than this build

You started an older Keel than before. Run the install line again to get the latest.

## The browser warns about 127.0.0.1

Enable Banking may only send you back to a secure address, so Keel makes its own certificate that no authority has signed. For
`127.0.0.1` you can continue. Never do that on your bank's own pages. [More about it](banks.md#if-the-address-has-to-start-with-https).

## I signed in at my bank, but no accounts came

The accounts are not linked to your application at Enable Banking. Open its control panel, link every account you want, and sign
in again from Keel. Check that you chose the same country in both.

## Bookings are missing

- **It is from yesterday.** Banks pass a payment on once it is booked, often a day or two later.
- **A whole account is missing.** Link it in Enable Banking's control panel, then choose *Sign in again* in Keel.
- **Older bookings are missing.** Choose *Fetch full history* in the ⋯ menu next to the bank. For what the bank no longer gives,
  [import a file](files.md).
- **The access ran out.** Keel shows the date next to the bank. [Renew it](banks.md#renew-the-access).

## Trades are missing

Refresh Parqet first, then sync Keel. [The steps](brokers.md#after-you-trade).

## Spending looks too high

Check **Review** → *Internal movements*. A transfer you have not linked counts as spending on one side and as income on the other.

## A balance is wrong

Compare it with your bank's app. If only one account is off, sync it again. If a CSV was imported before the bank was connected,
you may have the same account twice: *Exclude* or delete one of them.

## Still stuck?

[Open an issue](https://github.com/jonathantiedchen/keel/issues), without real bank data. Everyone can read it.

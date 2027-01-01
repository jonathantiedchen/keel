# When something doesn't work

Find what you see below, and what to do about it.

## Keel does not open

Open `http://127.0.0.1:4319` first. If nothing is there, the end of the log says why:

```bash
tail -n 20 ~/.keel/keel.log
```

On Linux and Windows, look in the window where you ran `npm start`.

| Message | What to do |
|---|---|
| macOS cannot verify Keel | [Allow it](install.md#mac) in System Settings |
| Move Keel to your Applications folder first | Drag Keel into Applications in Finder. If it is already there, drag it out and back in |
| Port 4319 is already in use | Another program uses it. Stop that one |
| Keel needs Node.js 24 or newer | Install it from [nodejs.org](https://nodejs.org), then run the install line again |
| Keel cannot use this computer's keychain | Unlock your keychain, or on Linux your password store |
| The keychain has no key for the existing database | Don't delete the file. [Restore your backup](backups.md#if-the-keychain-has-lost-the-key) |
| The database is newer than this build | [Update Keel](update.md#update) to the latest version |

Then start Keel again. The Mac app: quit it in its menu and open it. With the install line, on a Mac:

```bash
launchctl kickstart -k gui/$(id -u)/app.keel
```

## No accounts came after the bank sign-in

They are not linked at Enable Banking. Open its control panel, link every account you want, and sign in again from Keel. Choose the
same country in both.

## The browser warns about 127.0.0.1

That is Keel on your own computer, so you can continue. Never do that on your bank's pages.
[Why it happens](banks.md#if-the-address-has-to-start-with-https).

## Bookings are missing

| What is missing | What to do |
|---|---|
| The last day or two | Wait. Banks pass a payment on once it is booked |
| Everything since a certain day | Your access ran out. Choose *Sign in again* in the ⋯ menu |
| A whole account | Link it in Enable Banking's control panel, then *Sign in again* |
| Older bookings | Choose *Fetch full history*, or [import a file](files.md) |

## Trades are missing

[Refresh Parqet](brokers.md#after-you-trade), then sync Keel.

## Spending looks too high

A transfer may not be linked yet. Check **Review** → *Internal movements*.

## A balance is wrong

Sync the account again. If you imported a file before you connected the bank, you may have the account twice: *Exclude* or delete
one.

## Still stuck?

[Open an issue](https://github.com/jonathantiedchen/keel/issues), without real bank data. Everyone can read it.

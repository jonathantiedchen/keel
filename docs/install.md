# Install and update

You need [Node.js 24 or newer](https://nodejs.org) and git. On a Mac: `brew install node` and `xcode-select --install`.

## Mac

Paste this into Terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/jonathantiedchen/keel/main/install.sh | bash
```

The [script](../install.sh) does four things:

1. It finds the latest release and downloads it to `~/.local/share/keel`.
2. It installs the exact package versions from the lock file and builds the pages. This takes a minute or two.
3. It adds a login item, `app.keel`, so Keel starts when you log in, and again if it crashes.
4. It opens `http://127.0.0.1:4319`.

## Linux

The same line works. It installs Keel, but does not start it for you:

```bash
cd ~/.local/share/keel && npm start
```

Then open `http://127.0.0.1:4319`. Keel keeps the key to your data in a password store: GNOME Keyring, KWallet or
KeePassXC. One of them has to be running and unlocked, or Keel does not start. Most servers have none.

## Windows, or from source

There is no installer for Windows. These steps work there and on every other system:

```bash
git clone https://github.com/jonathantiedchen/keel.git
cd keel
npm install
npm run build
npm start
```

Every change is tested to start on Windows. Connecting a bank there is not tested. To update, run `git pull`, then
`npm install`, `npm run build` and `npm start` again.

This gives you the newest state of the code. For a release, run `git checkout v0.1.7` before `npm install`.

## Try the demo

A year of sample data, without touching your own. It lives in memory, needs no password store, and is gone when you stop it
with Ctrl-C.

```bash
git clone https://github.com/jonathantiedchen/keel.git
cd keel
npm install
npm run demo
```

It opens at `http://127.0.0.1:4330`, so it can run next to your own Keel.

## Update

Run the install line again. You get the latest release, and your data stays. The [changelog](../CHANGELOG.md) says what is
new. Before an update changes the database, Keel saves a copy of it and keeps the last three.

Keel does not look for updates by itself. The number at the bottom of **Settings** is the version you have.

## A certain version

```bash
curl -fsSL https://raw.githubusercontent.com/jonathantiedchen/keel/main/install.sh | KEEL_VERSION=v0.1.3 bash
```

An older version cannot open a database that a newer one has upgraded.

## Start, stop and restart

On a Mac, the login item does this for you. By hand:

```bash
launchctl kickstart -k gui/$(id -u)/app.keel
```

```bash
launchctl bootout gui/$(id -u)/app.keel
```

The first line restarts Keel. The second stops it until you log in again or run the install line.

## Remove Keel

```bash
bash ~/.local/share/keel/install.sh --uninstall
```

Your data in `~/.keel` stays. To delete that too, see [Delete your data](security.md#delete-your-data).

## Settings for the command line

You need none of these for normal use.

| Variable | What it does |
|---|---|
| `KEEL_DATA_DIR` | Where the data lives. Default `~/.keel`. Every folder gets its own key |
| `KEEL_PORT` | Default `4319`. Enable Banking and Parqet send you back to this port, so change it only if you registered another |
| `KEEL_VERSION` | For the installer: the release to install, such as `v0.1.3` |
| `KEEL_APP_DIR` | For the installer: where the program goes. Default `~/.local/share/keel` |
| `KEEL_NO_SERVICE` | For the installer: set it to `1` to install without the login item |

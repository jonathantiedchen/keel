# Install and update

## Mac

You need a Mac with Apple silicon (M1 or newer) and macOS 13.5 or newer. On an older Mac, use the [install line](#mac-in-terminal).

1. [Download Keel](https://github.com/jonathantiedchen/keel/releases/latest/download/Keel.dmg) and open `Keel.dmg`.
2. Drag Keel onto *Applications*, then open it from there. A small window says that macOS cannot verify Keel. Click **Done**.
   *Move to Trash* would delete Keel again.
3. Open **System Settings** → **Privacy & Security**, scroll down and click **Open Anyway** next to Keel. Confirm with your password.

Keel opens in your browser, and its icon appears in the menu bar at the top right of your screen. Keel has no window of its own. Click
the icon and choose *Start at Login* if you want Keel to start by itself. In full screen, move the pointer to the top edge to see it.

**Why macOS warns you:** Keel has no paid Apple developer account, so Apple has not checked this app. Download it only from the link
above. To compare your file with the checksum on the [release page](https://github.com/jonathantiedchen/keel/releases/latest):

```bash
shasum -a 256 ~/Downloads/Keel.dmg
```

On a Mac from work, *Open Anyway* may be switched off.

**You already use the install line?** Open the app and choose *Replace*. It takes the place of the Keel in the background, with the same
data. If macOS asks whether "node" may use the key to your data, choose *Always Allow*.

## Mac, in Terminal

You need [Node.js 24 or newer](https://nodejs.org) and git. Paste this into Terminal. Keel opens in your browser and starts by itself
from then on.

```bash
curl -fsSL https://raw.githubusercontent.com/jonathantiedchen/keel/main/install.sh | bash
```

Rather check first? Read the [script](../install.sh).

## Linux

You need [Node.js 24 or newer](https://nodejs.org) and git. Run the same line, then start Keel and open `http://127.0.0.1:4319`:

```bash
cd ~/.local/share/keel && npm start
```

GNOME Keyring, KWallet or KeePassXC has to be running and unlocked. Keel keeps the key to your data there.

## Windows

There is no installer yet. Keel starts on Windows, but connecting a bank there is not tested. You need
[Node.js 24 or newer](https://nodejs.org) and git.

```bash
git clone https://github.com/jonathantiedchen/keel.git
cd keel
npm install
npm run build
npm start
```

## Try the demo

[Open the demo](https://keel-finances.vercel.app/demo/) in your browser: no account, nothing to install. It stays in that tab and is gone when
you reload. It connects to nothing, and Keely has prepared answers only.

Or run it on your computer. A year of sample data at `http://127.0.0.1:4330`. It is gone when you stop it with Ctrl-C.

```bash
git clone https://github.com/jonathantiedchen/keel.git
cd keel
npm install
npm run demo
```

## Update

**The Mac app:** choose *See New Versions* in its menu and download the new `Keel.dmg`. Choose *Quit Keel* in the same
menu: closing the browser tab is not enough. Then drag the new Keel onto *Applications* and choose
*Replace*. Your data stays. macOS may ask you to allow the new version as it did the first one.

**The install line:** run it again. Your data stays. On Windows, run `git pull`, then the last three lines of the steps above.

Keel looks once a day for a new version and tells you in the sidebar. It installs nothing by itself. You see your version at the bottom
of **Settings**, where you can switch this off. The [changelog](../CHANGELOG.md) says what is new.

## Restart or stop

**The Mac app:** choose *Quit Keel* in its menu. Open it again to restart.

**The install line:** on a Mac, this restarts Keel:

```bash
launchctl kickstart -k gui/$(id -u)/app.keel
```

This stops it until you log in again:

```bash
launchctl bootout gui/$(id -u)/app.keel
```

## Remove Keel

**The Mac app:** switch off *Start at Login* in its menu, quit Keel and move it to the Trash.

**The install line:**

```bash
bash ~/.local/share/keel/install.sh --uninstall
```

Your data in `~/.keel` stays. To remove that too, see [Delete your data](security.md#delete-your-data).

## Advanced settings

You don't need these for normal use. Put them in front of the command, for the installer in front of `bash`.

| Variable | What it does |
|---|---|
| `KEEL_DATA_DIR` | Where the data lives. Default `~/.keel` |
| `KEEL_PORT` | Default `4319`. Enable Banking and Parqet send you back to this port |
| `KEEL_VERSION` | Installer: a certain release, such as `v0.1.11`. An older one cannot open data a newer one has upgraded |
| `KEEL_APP_DIR` | Installer: where the program goes. Default `~/.local/share/keel` |
| `KEEL_NO_SERVICE` | Installer: `1` installs without starting Keel at login |

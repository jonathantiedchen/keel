# Update, stop or remove

How you do it depends on how you installed Keel: with the Mac app or with the install line.

## Update

**The Mac app:** when Keel says there is a new version, click the note and choose **Update now**. Keel downloads it, checks that it is
really from Keel, and restarts. If the new version does not start, the one before comes back. Your data stays.

By hand, and for version 0.1.11, which has no such button: choose *See New Versions* in Keel's menu and download the new `Keel.dmg`. Choose
*Quit Keel* in the same menu: closing the browser tab is not enough. Then drag the new Keel onto *Applications* and choose
*Replace*. macOS may ask you to allow the new version as it did the first one.

**The install line:** run it again. Your data stays. On Windows, run `git pull`, then `npm install`, `npm run build` and `npm start`.

Keel looks once a day for a new version and tells you in the sidebar. It installs nothing until you say so. You see your version at the bottom
of **Settings** → **General**, where you can switch this off or click *Look for updates* to look at once. The [changelog](../CHANGELOG.md) says what is new.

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

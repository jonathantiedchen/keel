#!/usr/bin/env bash
# Installs or updates Keel and, on a Mac, keeps it running in the background (it starts when you log in):
#   curl -fsSL https://raw.githubusercontent.com/jonathantiedchen/keel/main/install.sh | bash
# It installs the latest release. Run it again to update. For a certain version, end the line with: | KEEL_VERSION=v0.1.0 bash
# To remove Keel (your data in ~/.keel stays): bash ~/.local/share/keel/install.sh --uninstall
set -euo pipefail

REPO="${KEEL_REPO:-https://github.com/jonathantiedchen/keel.git}"
APP="${KEEL_APP_DIR:-$HOME/.local/share/keel}"
DATA="${KEEL_DATA_DIR:-$HOME/.keel}"
PORT="${KEEL_PORT:-4319}" # Enable Banking redirects to this port: keep 4319 unless you registered another
LABEL=app.keel
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"

if [ "${1:-}" = "--uninstall" ]; then
  if [ "$(uname)" = Darwin ]; then launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true; rm -f "$PLIST"; fi
  rm -rf "$APP"
  echo "Keel is removed. Your data stays in $DATA, encrypted with the key in your keychain (service \"keel\")."
  exit 0
fi

if [ "$(uname)" = Darwin ] && [ -z "${KEEL_NO_SERVICE:-}" ] && pgrep -U "$(id -u)" -x Keel >/dev/null; then # both would want the same port
  echo "The Keel app is running on this Mac, so nothing was installed. The app is updated by replacing it: https://github.com/jonathantiedchen/keel/releases"
  echo "To use this command instead of the app: switch off Start at Login in its menu, quit it, and run this again. Your data stays."
  exit 1
fi
command -v git >/dev/null || { echo "Keel needs git. On a Mac: xcode-select --install"; exit 1; }
NODE="$(command -v node || true)"
if [ -z "$NODE" ] || [ "$("$NODE" -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  echo "Keel needs Node.js 24 or newer: brew install node, or the installer from https://nodejs.org"; exit 1
fi

VERSION="${KEEL_VERSION:-}"
if [ -z "$VERSION" ]; then # the highest vX.Y.Z tag is the latest release
  VERSION="$(git ls-remote --tags --refs --sort=-v:refname "$REPO" 'v*' | sed -nE 's#.*refs/tags/(v[0-9]+\.[0-9]+\.[0-9]+)$#\1#p' | sed -n 1p)"
  [ -n "$VERSION" ] || { echo "No Keel release found at $REPO"; exit 1; }
fi
echo "Getting Keel ${VERSION}…"
if [ -d "$APP/.git" ]; then
  git -C "$APP" fetch --quiet --depth 1 origin tag "$VERSION" --no-tags
  git -C "$APP" checkout --quiet "$VERSION"
else
  mkdir -p "$(dirname "$APP")"
  git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$VERSION" "$REPO" "$APP"
fi
cd "$APP"
echo "Installing and building (a minute or two)…"
npm ci --no-audit --no-fund --loglevel=error
npm run build --silent >/dev/null

if [ "$(uname)" != Darwin ] || [ -n "${KEEL_NO_SERVICE:-}" ]; then
  echo "Keel $VERSION is installed in $APP. Start Keel with:  cd \"$APP\" && npm start   then open http://127.0.0.1:$PORT"
  exit 0
fi

mkdir -p -m 700 "$DATA"
mkdir -p "$(dirname "$PLIST")"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$APP/src/server/main.ts</string></array>
  <key>WorkingDirectory</key><string>$APP</string>
  <key>EnvironmentVariables</key><dict>
    <key>NODE_ENV</key><string>production</string>
    <key>KEEL_PORT</key><string>$PORT</string>
    <key>KEEL_DATA_DIR</key><string>$DATA</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$DATA/keel.log</string>
  <key>StandardErrorPath</key><string>$DATA/keel.log</string>
</dict>
</plist>
EOF
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true # a running copy: restart it on the new version
for _ in $(seq 1 20); do launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1 || break; sleep 0.5; done
launchctl bootstrap "$DOMAIN" "$PLIST"

for _ in $(seq 1 30); do curl -fs -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 1; done
if ! curl -fs -o /dev/null "http://127.0.0.1:$PORT/"; then echo "Keel did not start. See $DATA/keel.log"; exit 1; fi
echo "Keel $VERSION runs at http://127.0.0.1:$PORT and starts by itself when you log in."
open "http://127.0.0.1:$PORT/"

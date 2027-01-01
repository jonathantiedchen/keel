#!/usr/bin/env bash
# Builds build-mac/Keel.app and Keel.dmg, the disk image people download, for Macs with Apple silicon. Needs Node.js, npm and Apple's command line tools:
#   npm ci && bash mac/build.sh
set -euo pipefail
cd "$(dirname "$0")/.."

# The Node.js inside the app. For a newer one, take the new checksum from https://nodejs.org/dist/<version>/SHASUMS256.txt
NODE=v26.15.1
SUM=6c0bb15defe2f5ce840456c1fbb47a9e53a5783ae6a6da0014b73bb81f0d2d20

VERSION="$(node -p 'require("./package.json").version')"
OUT=build-mac
APP="$OUT/Keel.app"
IN="$APP/Contents/Resources"
DMG="$OUT/Keel.dmg" # the same name in every release, so that a link to the latest one keeps working
rm -rf "$APP" "$OUT/icon.iconset" "$OUT/image" "$DMG"
mkdir -p "$APP/Contents/MacOS" "$IN/app" "$OUT/icon.iconset"

TAR="$OUT/node-$NODE-darwin-arm64.tar.xz"
[ -f "$TAR" ] || curl -fsSL "https://nodejs.org/dist/$NODE/node-$NODE-darwin-arm64.tar.xz" -o "$TAR"
echo "$SUM  $TAR" | shasum -a 256 -c - >/dev/null || { echo "$TAR is not the expected file. Delete it and try again."; exit 1; }
# Never sign this file again: the keychain knows Keel by its signature, and with another one macOS asks for access after an update.
tar -xOf "$TAR" "node-$NODE-darwin-arm64/bin/node" > "$IN/node"
tar -xOf "$TAR" "node-$NODE-darwin-arm64/LICENSE" > "$IN/node-LICENSE.txt"
chmod 755 "$IN/node"

npm run build --silent >/dev/null
cp -R src dist package.json package-lock.json LICENSE "$IN/app/"
find "$IN/app/src" -name '*.test.ts' -delete
(cd "$IN/app" && npm ci --omit=dev --no-audit --no-fund --loglevel=error >/dev/null)
rm -rf "$IN/app/node_modules/better-sqlite3-multiple-ciphers/"{deps,src} # C sources
find "$IN/app/node_modules" -name '*.node' ! -name '*darwin-arm64*' -delete # other systems

sed 's/viewBox="0 0 64 64"/viewBox="-7.8 -7.8 79.6 79.6"/' web/favicon.svg > "$OUT/icon.svg" # the margin other Mac icons have
for s in 16 32 128 256 512; do
  sips -s format png -z $s $s "$OUT/icon.svg" --out "$OUT/icon.iconset/icon_${s}x$s.png" >/dev/null
  sips -s format png -z $((s * 2)) $((s * 2)) "$OUT/icon.svg" --out "$OUT/icon.iconset/icon_${s}x$s@2x.png" >/dev/null
done
iconutil -c icns "$OUT/icon.iconset" -o "$IN/Keel.icns"
rm -rf "$OUT/icon.iconset" "$OUT/icon.svg"

cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>app.keel.mac</string>
  <key>CFBundleName</key><string>Keel</string>
  <key>CFBundleExecutable</key><string>Keel</string>
  <key>CFBundleIconFile</key><string>Keel</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>13.5</string>
  <key>LSUIElement</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict>
</plist>
EOF
swiftc -O -target arm64-apple-macos13.5 mac/Keel.swift -o "$APP/Contents/MacOS/Keel"
codesign --force --sign - "$APP" # for this Mac only: no Apple developer account yet
codesign --verify --strict "$APP"
mkdir "$OUT/image"
ditto "$APP" "$OUT/image/Keel.app"
ln -s /Applications "$OUT/image/Applications" # to drag Keel onto
hdiutil create -quiet -volname "Keel $VERSION" -fs HFS+ -srcfolder "$OUT/image" -format UDZO "$DMG"
rm -rf "$OUT/image"
echo "Built $APP and $DMG ($(du -h "$DMG" | cut -f1 | tr -d ' '))"

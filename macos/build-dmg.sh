#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
command -v xcrun >/dev/null || { echo "Xcode Command Line Toolsが必要です。" >&2; exit 1; }
command -v hdiutil >/dev/null || { echo "macOS上で実行してください。" >&2; exit 1; }
APP="$ROOT/dist/Nekora Swordfight.app"
STAGE="$ROOT/dist/dmg"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$STAGE"
cp "$ROOT/index.html" "$APP/Contents/Resources/index.html"
xcrun swiftc -O -framework AppKit -framework WebKit "$ROOT/macos/NekoraApp.swift" -o "$APP/Contents/MacOS/Nekora"
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Nekora</string>
<key>CFBundleIdentifier</key><string>com.nekora.swordfight</string>
<key>CFBundleName</key><string>Nekora Swordfight</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0.0</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
plutil -lint "$APP/Contents/Info.plist"
codesign --force --deep --sign - "$APP"
rm -rf "$STAGE"
mkdir -p "$STAGE"
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
hdiutil create -volname "Nekora Swordfight" -srcfolder "$STAGE" -ov -format UDZO "$ROOT/dist/Nekora-Swordfight-macOS.dmg"
hdiutil verify "$ROOT/dist/Nekora-Swordfight-macOS.dmg"
shasum -a 256 "$ROOT/dist/Nekora-Swordfight-macOS.dmg" > "$ROOT/dist/Nekora-Swordfight-macOS.dmg.sha256"
echo "完成: $ROOT/dist/Nekora-Swordfight-macOS.dmg"

#!/usr/bin/env bash
# Print the executable path for the smoke fixture. Keep the client and profile outside the bundle.
set -euo pipefail
if [[ "$(uname -s)" != Darwin ]]; then
  echo "The native development bundle requires macOS" >&2
  exit 1
fi

cd "$(dirname "$0")/.."
cargo build --locked --target-dir target -p harness-desktop >&2

name="Harness Native"
bundle="$PWD/target/debug/$name.app"
contents="$bundle/Contents"
binary="$contents/MacOS/$name"
mkdir -p "$contents/MacOS" "$contents/Resources"
install -m 755 target/debug/harness-desktop "$binary"
install -m 644 src-tauri/icons/icon.icns "$contents/Resources/icon.icns"
cat > "$contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleIdentifier</key><string>dev.xlsft.harness.native</string>
  <key>CFBundleName</key><string>$name</string>
  <key>CFBundleDisplayName</key><string>$name</string>
  <key>CFBundleExecutable</key><string>$name</string>
  <key>CFBundleIconFile</key><string>icon.icns</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST
codesign --force --sign - "$bundle" >&2
printf '%s\n' "$binary"

#!/usr/bin/env bash
# Print only the signed executable path on stdout so the smoke fixture can launch it.
set -euo pipefail
if [[ "$(uname -s)" != Darwin ]]; then
  echo "The native development bundle requires macOS" >&2
  exit 1
fi

cd "$(dirname "$0")/.."
profile=debug
if [[ "${1:-}" == --release ]]; then
  profile=release
  shift
  cargo build --locked --target-dir target -p harness-desktop --release >&2
else
  cargo build --locked --target-dir target -p harness-desktop >&2
fi

name="Harness Native"
output="$PWD/target/$profile"
case "${1:-}" in
  "") bash scripts/build-client.sh "$(rustc -vV | sed -n 's/^host: //p')" "$output" >&2 ;;
  --no-build-sidecar) ;;
  --demo) output="$output/demo" ;;
  *) echo "Usage: $0 [--no-build-sidecar | --demo]" >&2; exit 2 ;;
esac
bundle="$output/$name.app"
contents="$bundle/Contents"
binary="$contents/MacOS/$name"
mkdir -p "$contents/MacOS" "$contents/Resources"
install -m 755 "target/$profile/harness-desktop" "$binary"
# The demo supplies a temporary client explicitly and never changes the standalone app.
if [[ "${1:-}" != --demo ]]; then
  for helper in harness-client harness-computer-helper; do
    install -m 755 "$output/$helper" "$contents/MacOS/$helper"
    codesign --force --sign - "$contents/MacOS/$helper" >&2
  done
fi
install -m 644 assets/icon.icns "$contents/Resources/icon.icns"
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
  <key>NSMicrophoneUsageDescription</key><string>Dictation turns what you say into a message.</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST
codesign --force --sign - "$bundle" >&2
printf '%s\n' "$binary"

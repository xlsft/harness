#!/usr/bin/env bash
# Builds harness-client for the host as the Tauri sidecar: src-tauri/binaries/harness-client-<target triple>.
# Tauri copies it next to the app executable (dev and bundle), where the shell starts it. On macOS, also the native
# helper of computer use (packages/client/computeruse/helper), listed in tauri.macos.conf.json.
# TAURI_TARGET_TRIPLE builds for another architecture; HARNESS_VERSION stamps a release version (the app's own, see
# docs/release.md); the stamped Distribution makes `harness-client update` refuse, as the app updates the sidecar.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
triple="${TAURI_TARGET_TRIPLE:-$(rustc -vV | sed -n 's/^host: //p')}"
ext=""
[[ "$triple" == *windows* ]] && ext=".exe"
key=""
if [[ -n "${HARNESS_VERSION:-}" ]]; then
  # SSH uploads verify the target platform archive even though Tauri updates the app.
  key="$(node -p 'require(process.argv[1]).plugins.updater.pubkey' "$here/src-tauri/tauri.conf.json")"
fi
bash "$here/scripts/build-client.sh" "$triple" "$here/src-tauri/binaries" "-$triple" "${HARNESS_VERSION:-}" "$key"

# `tauri dev` copies external binaries only when the shell itself is rebuilt; refresh the copy it runs.
# Remove first: copying over a binary that has already run keeps its inode, macOS still holds the old
# code signature for that inode, and kills every later run of the new file (exit 137, no output).
for dir in "$here/src-tauri/target/debug" "$here/src-tauri/target/$triple/debug"; do
  if [[ -d "$dir" ]]; then
    rm -f "$dir/harness-client$ext"
    cp "$here/src-tauri/binaries/harness-client-$triple$ext" "$dir/harness-client$ext"
    echo "sidecar: refreshed ${dir#$here/}/harness-client$ext"
    if [[ "$triple" == *apple-darwin* ]]; then
      helper="harness-computer-helper"
      rm -f "$dir/$helper"
      cp "$here/src-tauri/binaries/$helper-$triple" "$dir/$helper"
    fi
  fi
done

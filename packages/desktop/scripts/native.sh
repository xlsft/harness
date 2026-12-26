#!/usr/bin/env bash
# Run the native development build with its own agent beside the executable.
set -euo pipefail

usage() {
  echo "Usage: $0 [--no-build-sidecar] [--isolated-home PATH]"
}

build=true
while (( $# )); do
  case "$1" in
    --no-build-sidecar) build=false ;;
    --isolated-home)
      if [[ -z "${2:-}" || "$2" == --* ]]; then
        usage >&2
        exit 2
      fi
      export HARNESS_HOME="$2" HARNESS_KEYRING=0 HARNESS_NO_SYNC=1
      unset HARNESS_ACCESS_TOKEN HARNESS_DEVICE_TOKEN HARNESS_SERVER HARNESS_SERVER_URL
      shift
      ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
  shift
done

here="$(cd "$(dirname "$0")/.." && pwd)"
triple="$(rustc -vV | sed -n 's/^host: //p')"
if [[ -z "$triple" ]]; then
  echo "Cannot determine the Rust host triple" >&2
  exit 1
fi
if [[ "$build" == true ]]; then
  bash "$here/scripts/build-client.sh" "$triple" "$here/target/debug"
fi
sidecar="$here/target/debug/harness-client"
if [[ "$triple" == *windows* ]]; then
  sidecar="$sidecar.exe"
fi
if [[ ! -x "$sidecar" ]]; then
  echo "Missing executable $sidecar. Run $0 without --no-build-sidecar." >&2
  exit 1
fi
exec cargo run --locked --target-dir "$here/target" --manifest-path "$here/Cargo.toml" -p harness-desktop -- --sidecar "$sidecar"

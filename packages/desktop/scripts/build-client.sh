#!/usr/bin/env bash
# Build the desktop-managed agent and its platform helper for one Rust target.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
triple="${1:?expected a target triple}"
out="${2:?expected an output directory}"
suffix="${3:-}"
version="${4:-}"
key="${5:-}"

case "$triple" in
  aarch64-*) goarch=arm64; swiftarch=arm64 ;;
  x86_64-*) goarch=amd64; swiftarch=x86_64 ;;
  *) echo "unsupported target $triple" >&2; exit 1 ;;
esac
ext=""
case "$triple" in
  *apple-darwin*) goos=darwin ;;
  *windows*) goos=windows; ext=".exe" ;;
  *linux*) goos=linux ;;
  *) echo "unsupported target $triple" >&2; exit 1 ;;
esac

module=github.com/xlsft/harness/packages/client
ldflags="-X $module/config.Distribution=desktop"
if [[ -n "$version" ]]; then
  [[ -n "$key" && "$key" != undefined && "$key" != null ]] || { echo "missing updater public key" >&2; exit 1; }
  ldflags="-s -w -X $module/config.Version=$version -X $module/selfupdate.PublicKey=$key $ldflags"
fi
mkdir -p "$out"
out="$(cd "$out" && pwd)"
binary="$out/harness-client$suffix$ext"
(cd "$here/../client" && CGO_ENABLED=0 GOOS="$goos" GOARCH="$goarch" go build -trimpath -ldflags "$ldflags" -o "$binary" ./cmd/harness-client)
echo "sidecar: ${binary#"$here"/}"
if [[ "$goos" == darwin ]]; then
  helper="$out/harness-computer-helper$suffix"
  bash "$here/../client/computeruse/helper/build.sh" "$helper" "$swiftarch-apple-macos12"
  echo "sidecar: ${helper#"$here"/}"
fi

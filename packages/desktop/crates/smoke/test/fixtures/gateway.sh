# Shared by run.sh and demo.sh from the smoke crate directory.
work="$(mktemp -d "${TMPDIR:-/tmp}/harness-native.XXXXXXXX")"
work="$(cd "$work" && pwd)"
gateways=()
cleanup() {
  for gateway in "${gateways[@]:-}"; do
    [[ -n "$gateway" ]] || continue
    kill "$gateway" 2>/dev/null || true
    wait "$gateway" 2>/dev/null || true
  done
  rm -rf "$work"
}
trap cleanup EXIT

echo "Building harness-client and the echo gateway"
(
  cd ../../../client
  go build -o "$work/harness-client" ./cmd/harness-client
  go build -o "$work/fakegateway" ./internal/fakegateway/cmd/fakegateway
)
start_gateway() {
  local scenario="$1" log="$2" gateway
  "$work/fakegateway" -addr 127.0.0.1:0 -scenario "$scenario" >"$log" &
  gateway=$!
  gateways+=("$gateway")
  for _ in {1..100}; do
    if grep -q 'listening on' "$log"; then break; fi
    kill -0 "$gateway"
    sleep 0.1
  done
  url="$(awk '/listening on/ {print $NF; exit}' "$log")"
  [[ "$url" =~ ^http://127\.0\.0\.1:[0-9]+$ ]] || { echo "Local gateway failed to start" >&2; exit 1; }
}
start_gateway echo "$work/gateway.log"

mkdir -p "$work/home" "$work/tmp"
export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}" RUSTUP_HOME="${RUSTUP_HOME:-$HOME/.rustup}"
export HOME="$work/home" HARNESS_TMPDIR="$work/tmp" HARNESS_NO_SHELL_SNAPSHOT=1
export HARNESS_HOME="$work/home/.harness" HARNESS_KEYRING=0 HARNESS_NO_SYNC=1
unset HARNESS_DEVICE_TOKEN HARNESS_ACCESS_TOKEN HARNESS_SERVER HARNESS_SERVER_URL

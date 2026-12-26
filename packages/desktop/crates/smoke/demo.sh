#!/usr/bin/env bash
# Display the real GPUI client against a throwaway loopback account.
set -euo pipefail
cd "$(dirname "$0")"
source test/fixtures/gateway.sh

# The echo gateway grants its own device code on the second poll.
"$work/harness-client" login --json "$url" >/dev/null
source test/fixtures/projects.sh
echo "Opening Harness with a temporary local account"
if [[ "$(uname -s)" == Darwin ]]; then
  binary="$(bash ../../scripts/native-bundle.sh --demo)"
  "$binary" --sidecar "$work/harness-client"
else
  cargo run --locked -p harness-desktop -- --sidecar "$work/harness-client"
fi

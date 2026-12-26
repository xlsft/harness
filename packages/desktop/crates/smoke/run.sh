#!/usr/bin/env bash
# Run the native desktop transport against the real Go sidecar and the local echo gateway.
set -euo pipefail
cd "$(dirname "$0")"
source test/fixtures/gateway.sh
export HARNESS_SMOKE_GATEWAY="$url" HARNESS_SMOKE_DIR="$work"
cargo test --locked -p harness-smoke --tests -- --include-ignored

#!/usr/bin/env bash
# Run the native desktop transport against the real Go sidecar and the local echo gateway.
set -euo pipefail
cd "$(dirname "$0")"
source test/fixtures/gateway.sh
export HARNESS_SMOKE_GATEWAY="$url" HARNESS_SMOKE_DIR="$work"
start_gateway ide "$work/ide.log"
export HARNESS_SMOKE_IDE="$url"
# Keep the interactive terminal in the fixture home with no inherited startup scripts.
export SHELL=/bin/sh
unset ENV BASH_ENV PROMPT_COMMAND PS1
cargo test --locked -p harness-smoke --tests -- --include-ignored

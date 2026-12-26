#!/bin/sh
set -eu
test "$*" = 'serve --listen 127.0.0.1:0'
test "${#HARNESS_AGENT_TOKEN}" = 64
test "$HARNESS_EXIT_WITH_PARENT" = 1
test "$HARNESS_EXIT_WITH_STDIN" = 1
test "$HARNESS_KEYRING" = 0
test "$HARNESS_NO_SYNC" = 1
test -z "${HARNESS_ACCESS_TOKEN+x}"
test -z "${HARNESS_DEVICE_TOKEN+x}"
test -z "${HARNESS_SERVER_URL+x}"
case "$HARNESS_HOME" in
  silent) read -r _ || exit 0 ;;
  fail) echo "failed $HARNESS_AGENT_TOKEN" >&2; exit 3 ;;
  normal) echo 'harness-client: serving AgentService on http://127.0.0.1:43210 (Connect over HTTP/1.1 and h2c)' >&2 ;;
  *) exit 2 ;;
esac
read -r _ || exit 0

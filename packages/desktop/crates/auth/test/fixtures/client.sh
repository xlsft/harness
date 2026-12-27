#!/bin/sh
set -eu
[ "$HARNESS_DESKTOP_VERSION" = "1.1.0" ]
[ "$HARNESS_KEYRING" = 0 ] && [ "$HARNESS_NO_SYNC" = 1 ] || exit 1
test -z "${HARNESS_ACCESS_TOKEN+x}"
test -z "${HARNESS_DEVICE_TOKEN+x}"
test -z "${HARNESS_SERVER_URL+x}"
cd "$HARNESS_HOME"

case "$*" in
  "config machine --json")
    if [ -f invalid_managed ]; then
      echo '{"serverUrl":"https://managed.test/?code=fixture"}'
    elif [ -f managed ]; then
      echo '{"serverUrl":"https://managed.test","disableUpdates":true}'
    else
      echo '{}'
    fi ;;
  "whoami --json")
    if [ -f upgrade ]; then
      echo '{"signed_in":false,"event":"error","server":"https://upgrade.test","incompatible":{"current":"1.1.0","minimum":"1.2.0","serverVersion":"1.2.0","saved":true}}'
    elif [ -f signed_out_server ]; then
      echo '{"signed_in":false,"server":"https://selected.test/path/"}'
    elif [ -f signed_in ]; then
      echo '{"signed_in":true,"server":"https://managed.test","email":"user@example.org"}'
    else
      echo '{"signed_in":false,"error":"not logged in"}'
    fi ;;
  "login --json https://managed.test")
    echo '{"event":"code","verification_uri":"https://managed.test/device?code=ABC","user_code":"ABC"}'
    touch signed_in
    if [ -f hold_after_commit ]; then exec sleep 60; fi
    echo '{"event":"signed_in","server":"https://managed.test","email":"user@example.org","device_id":"id"}' ;;
  "login --json https://wait.test")
    echo "$$" > pid
    echo '{"event":"code","verification_uri":"https://wait.test/device","user_code":"ABC"}'
    exec sleep 60 ;;
  "login --json https://upgrade.test")
    echo '{"event":"error","message":"update required","incompatible":{"current":"1.1.0","minimum":"1.2.0","serverVersion":"1.2.0","saved":false}}'
    exit 1 ;;
  "login --json https://expired.test")
    echo '{"event":"code","verification_uri":"https://expired.test/device","user_code":"ABC"}'
    echo '{"event":"error","message":"device code expired"}'
    exit 1 ;;
  "login --json https://denied.test")
    echo '{"event":"error","message":"access denied"}'
    exit 1 ;;
  "login --json https://save.test")
    echo '{"event":"error","message":"save credentials: private path"}'
    exit 1 ;;
  "login --json https://request.test")
    echo '{"event":"error","message":"request device code: private server"}'
    exit 1 ;;
  "login --json https://invalid.test")
    echo '{"event":"code","verification_uri":"https://invalid.test/device","user_code":"  "}'
    exit 1 ;;
  "login --json https://crash.test")
    echo "private diagnostic" >&2
    exit 1 ;;
  "logout") mv signed_in signed_out ;;
  *) exit 1 ;;
esac

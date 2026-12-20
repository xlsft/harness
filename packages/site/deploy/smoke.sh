#!/usr/bin/env bash
set -euo pipefail

container=$(docker run --detach --publish 127.0.0.1::3000 "${1:?image required}")
trap 'docker rm -f "$container" >/dev/null' EXIT
url="http://$(docker port "$container" 3000/tcp)"
curl -fsS --retry 5 --retry-all-errors --retry-delay 1 "$url/" -o /dev/null
curl -fsSI "$url/docs/deployment" | grep -iq '^link: .*as=style'
curl -fsSI -H 'Accept-Encoding: br, gzip' "$url/" | grep -iq '^content-encoding: br'
curl -fsSI -H 'Accept-Encoding: gzip' "$url/docs/" | grep -iq '^content-encoding: gzip'
test "$(curl -sS -o /dev/null -w '%{http_code}' "$url/docs/not-found")" = 404

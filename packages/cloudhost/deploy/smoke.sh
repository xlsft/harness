#!/bin/bash
# Run as root against an isolated test host with a local CloudHost service.
set -euo pipefail
socket=${HARNESS_CLOUD_HOST_SOCKET:-/run/harness-cloudhost/api/host.sock}
id=smoke-$(cat /proc/sys/kernel/random/uuid)
rpc() {
  curl --fail-with-body -sS --unix-socket "$socket" -H 'Content-Type: application/json' \
    -d "$2" "http://localhost/harness.cloudhost.v1.HostService/$1"
}
guest() {
  /usr/local/bin/runsc --root=/run/harness-cloudhost/runsc exec "$id" "$@"
}
sandbox_pid() {
  /usr/local/bin/runsc --root=/run/harness-cloudhost/runsc state "$id" |
    sed -nE 's/.*"pid":[[:space:]]*([0-9]+).*/\1/p'
}
spec() {
  printf '{"instanceId":"%s","imageId":"%s","vcpu":%s,"ramGib":%s,"diskGib":%s}' "$id" "$1" "${3:-1}" "${4:-1}" "$2"
}
request="{\"instanceId\":\"$id\"}"
rpc Inspect '{}'
trap 'rpc Delete "$request"' EXIT
for image in debian-12 debian-13 ubuntu-24.04 ubuntu-26.04; do
  rpc Ensure "$(spec "$image" 2)"
  rpc Status "$request" | grep -Eq '"running":[[:space:]]*true'
  guest sh -ec '. /etc/os-release; echo "$ID-$VERSION_ID"' | grep -Fx "$image"
  guest sh -ec 'echo preserved >/root/marker'
  group="/sys/fs/cgroup/harness-cloudhost-$id"
  pid=$(sandbox_pid)
  test -n "$pid"
  rpc Ensure "$(spec "$image" 3 2 2)"
  test "$(cat "$group/cpu.max")" = "200000 100000"
  test "$(cat "$group/memory.max")" = 2147483648
  test "$(cat "$group/memory.high")" = 2013265920
  test "$(sandbox_pid)" = "$pid"
  rpc Ensure "$(spec "$image" 3)"
  test "$(cat "$group/cpu.max")" = "100000 100000"
  test "$(cat "$group/memory.max")" = 1073741824
  test "$(cat "$group/memory.high")" = 1006632960
  test "$(sandbox_pid)" = "$pid"
  guest sh -ec 'test "$(df -B1 --output=size / | tail -1)" -gt 2147483648'
  if rpc Ensure "$(spec "$image" 2)"; then echo "disk shrink accepted" >&2; exit 1; fi
  if [[ $image == debian-13 ]]; then
    # Simulate an unexpected init exit. No Ensure is sent during recovery.
    /usr/local/bin/runsc --root=/run/harness-cloudhost/runsc kill "$id" KILL
    for attempt in {1..30}; do
      sleep 1
      if rpc Status "$request" | grep -Eq '"running":[[:space:]]*true'; then
        current=$(sandbox_pid)
        if [[ -n $current && $current != "$pid" ]]; then break; fi
      fi
    done
    test -n "${current:-}"
    test "$current" != "$pid"
    guest grep -Fx preserved /root/marker
    test "$(cat "$group/memory.high")" = 1006632960
  fi
  rpc Stop "$request"
  if [[ $image == debian-13 ]]; then
    sleep 5
    test ! -d "$group"
  fi
  rpc Ensure "$(spec "$image" 3)"
  guest grep -Fx preserved /root/marker
  guest timeout 15 getent ahostsv4 deb.debian.org
  guest timeout 10 bash -c 'echo >/dev/tcp/deb.debian.org/443'
  rpc Delete "$request"
done

# Stopping the first sandbox must not delete a shared parent cgroup or
# interrupt the second sandbox's network.
second=smoke-$(cat /proc/sys/kernel/random/uuid)
other="{\"instanceId\":\"$second\"}"
trap 'rpc Delete "$request"; rpc Delete "$other"' EXIT
rpc Ensure "$(spec debian-12 2)"
rpc Ensure "$(id=$second spec debian-12 2)"
rpc Stop "$request"
test ! -d "/sys/fs/cgroup/harness-cloudhost-$id"
test -d "/sys/fs/cgroup/harness-cloudhost-$second"
id=$second guest timeout 10 getent ahostsv4 deb.debian.org
rpc Delete "$request"
rpc Delete "$other"

if [[ ${HARNESS_TEST_SOFTWARE:-0} == 1 ]]; then
  id=packages-$(cat /proc/sys/kernel/random/uuid)
  request="{\"instanceId\":\"$id\"}"
  trap 'rpc Delete "$request"' EXIT
  environment_spec() {
    printf '{"instanceId":"%s","imageId":"%s","vcpu":2,"ramGib":3,"diskGib":10,"softwareIds":["cli","python"]}' "$id" "$1"
  }
  rpc Ensure "$(spec debian-12 10 2 3)"
  guest touch /root/before
  pid=$(sandbox_pid)
  test -n "$pid"
  rpc Ensure "$(environment_spec debian-12)"
  test "$(sandbox_pid)" = "$pid"
  guest sh -ec 'test -f /root/before && git --version && uv --version && pytest --version'
  op=$(cat /proc/sys/kernel/random/uuid)
  reinstall=$(printf '{"operationId":"%s","target":%s}' "$op" "$(environment_spec debian-13)")
  rpc Reinstall "$reinstall"
  guest sh -ec '. /etc/os-release; test "$VERSION_ID" = 13; test ! -e /root/before; git --version; uv --version; pytest --version; touch /root/after'
  rpc Reinstall "$reinstall"
  guest test -f /root/after
fi

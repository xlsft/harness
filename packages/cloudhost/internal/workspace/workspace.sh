# Executed inside the sandbox. Registry keys are server identity digests.
set -euo pipefail
umask 077
registry=/var/lib/harness-users
action=$1
shift
if [[ $action == ensure ]]; then
    # Older Node archives left bin owned by the archive UID. The client installer runs without capabilities.
    [[ ! -L /usr/local && ! -L /usr/local/bin ]]
    if [[ -d /usr/local/bin && ! -O /usr/local/bin ]]; then
        /usr/bin/chown -h 0:0 /usr/local/bin
    fi
    python3 -I -S - "$@" <<'ACCOUNT_SCRIPT'
##ACCOUNT##
ACCOUNT_SCRIPT
fi
if [[ ! -d $registry ]]; then
    [[ $action == restore || $action == snapshot ]]
    exit
fi
boot=$(cat /proc/sys/kernel/random/boot_id)

load_account() {
    [[ $1 =~ ^[a-f0-9]{64}$ ]]
    dir=$registry/$1
    read -r login uid gid home subuid subgid < "$dir/account"
    [[ $home =~ ^/home/[a-z_][a-z0-9_-]*$ && $uid -ge 1000 && $gid -ge 1000 ]]
    [[ $(id -u "$login") == "$uid" && $(id -g "$login") == "$gid" ]]
    envs=(/usr/bin/env -i PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin HOME="$home" USER="$login" LOGNAME="$login" LC_ALL=C.UTF-8
        XDG_RUNTIME_DIR="$home/run" CONTAINER_HOST="unix://$home/run/pod.sock" DOCKER_HOST="unix://$home/run/pod.sock")
}

namespace() {
    read -r started pid < "$dir/network" || return 1
    [[ $started == "$boot" && $pid =~ ^[1-9][0-9]*$ && -e /proc/$pid/ns/net ]] || return 1
    grep -q '^Uid:[[:space:]]*0[[:space:]]' "/proc/$pid/status" || return 1
    [[ $(cat "/proc/$pid/comm") == sleep ]] || return 1
    ns=(/usr/bin/nsenter --net="/proc/$pid/ns/net")
}

# User commands cannot inherit the capabilities used for namespace setup.
user_command() {
    user_cmd=("${ns[@]}" /usr/bin/setpriv --reuid="$uid" --regid="$gid" --clear-groups --bounding-set=-all --no-new-privs \
        "${envs[@]}" /bin/bash -ec 'cd "$HOME"; exec "$@"' --)
}

as_user() {
    user_command
    "${user_cmd[@]}" "$@"
}

start_network() {
    if namespace 2>/dev/null; then return; fi
    unshare -n /bin/sleep infinity </dev/null >/dev/null 2>&1 &
    pid=$!
    # Wait for unshare to complete before giving slirp the namespace handle.
    for i in {1..100}; do
        if [[ $(cat "/proc/$pid/comm") == sleep ]]; then break; fi
        sleep .02
    done
    [[ $(cat "/proc/$pid/comm") == sleep ]]
    ns=(/usr/bin/nsenter --net="/proc/$pid/ns/net")
    /usr/bin/slirp4netns --disable-host-loopback --enable-sandbox --enable-seccomp --mtu=1500 \
        --netns-type=path "/proc/$pid/ns/net" tap0 </dev/null >"$dir/slirp.log" 2>&1 &
    "${ns[@]}" /bin/bash -ec '
        for i in {1..80}; do ip link show tap0 >/dev/null 2>&1 && break; sleep .05; done
        ip link set lo up
        ip link set tap0 up
        ip addr add 10.0.2.100/24 dev tap0
        ip route add default via 10.0.2.2'
    printf '%s %s\n' "$boot" "$pid" > "$dir/network"
}

start_podman() {
    [[ -x /usr/bin/podman ]] || return 0
    if as_user timeout 4 podman info >/dev/null 2>&1; then return; fi
    # Only the user touches files in their own home. Move transient state out
    # of the way after a reboot, leaving the image and volume store intact.
    as_user /bin/bash -ec '
        if [[ -e run && $(cat run/boot 2>/dev/null) != "$1" ]]; then
            mv run "$(mktemp -d .old-run-XXXXXXXX)/run"
        fi
        mkdir -m700 -p run
        echo "$1" >run/boot
    ' -- "$boot"
    sed "s|/home/tester|$home|g" <<'PODMAN_SCRIPT' | as_user /bin/bash -es
##PODMAN##
PODMAN_SCRIPT
    "${ns[@]}" /usr/bin/unshare --map-users=0:"$uid":1 --map-users=1:"$subuid":65535 \
        --map-groups=0:"$gid":1 --map-groups=1:"$subgid":65535 --setuid 0 --setgid 0 \
        --mount --propagation private /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin \
        HOME="$home" USER="$login" XDG_RUNTIME_DIR="$home/run" \
        CONTAINERS_CONF="$home/.local/lib/harness/containers.conf" CONTAINERS_STORAGE_CONF="$home/.local/lib/harness/storage.conf" \
        _CONTAINERS_USERNS_CONFIGURED=done _CONTAINERS_ROOTLESS_UID="$uid" _CONTAINERS_ROOTLESS_GID="$gid" \
        /bin/bash -ec 'cd "$HOME"; umask 077; exec /usr/bin/tini -s -- podman system service --time=0 "unix://$HOME/run/pod.sock" >run/podman.log 2>&1' \
        </dev/null >/dev/null 2>&1 &
    for i in {1..60}; do
        if as_user timeout 3 podman info >/dev/null 2>&1; then return; fi
        sleep .1
    done
    return 1
}

containers() {
    user_command
    python3 -I -S - "$1" "$dir" "$boot" "${user_cmd[@]}" <<'CONTAINER_SCRIPT'
##CONTAINERS##
CONTAINER_SCRIPT
}

monitor() {
    [[ -x /usr/bin/podman ]] || return 0
    containers watch </dev/null >/dev/null 2>&1 &
}

case $action in
    command)
        load_account "$1"
        shift
        namespace
        as_user "$@"
        ;;
    ensure)
        load_account "$1"
        start_network
        start_podman
        monitor
        ;;
    restore|snapshot)
        for record in "$registry"/*/account; do
            [[ -f $record ]] || continue
            key=${record%/account}
            load_account "${key##*/}"
            if [[ $action == restore ]]; then
                start_network
                start_podman
                if [[ -x /usr/bin/podman ]]; then
                    containers restore
                    monitor
                fi
            elif [[ -x /usr/bin/podman ]] && namespace; then
                containers snapshot
            fi
        done
        ;;
    *) exit 1 ;;
esac

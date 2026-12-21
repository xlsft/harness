import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { isIP } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Client } from "ssh2";
import { sha256 } from "../lib/ids.ts";
import { ApiError } from "../lib/errors.ts";

const execute = promisify(execFile);
const INSTALL_TIMEOUT_MS = 15 * 60_000;
const CHECK_HOST = `set -eu
umask 077
test "$(id -u)" = 0 && test "$(uname -m)" = x86_64 || exit 41
. /etc/os-release
case "$ID" in ubuntu|debian) ;; *) exit 41 ;; esac
test -d /run/systemd/system && test -f /sys/fs/cgroup/cgroup.controllers || exit 41
exec 9>/run/harness-cloudhost-install.lock
flock -n 9 || exit 42
test ! -e /etc/systemd/system/harness-cloudhost.service && test ! -e /etc/harness-cloudhost || exit 42
if getent passwd harness-transfer >/dev/null || getent group harness-transfer >/dev/null ||
   test -e /var/lib/harness-transfer || test -L /var/lib/harness-transfer; then exit 42; fi`;
const INSTALL_COMMAND = `${CHECK_HOST}
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
cd "$stage"
tar -xf -
umask 022
export DEBIAN_FRONTEND=noninteractive
apt-get -o Acquire::Retries=3 update
apt-get install -y --no-install-recommends ca-certificates curl zstd iproute2 iptables nftables util-linux e2fsprogs skopeo umoci kmod procps passwd openssh-client
command -v ssh >/dev/null
test -c /dev/loop-control || modprobe loop
test -c /dev/loop-control
if ! test -x /usr/local/bin/runsc; then
  url=https://storage.googleapis.com/gvisor/releases/release/latest/x86_64
  curl -fsS --retry 3 --max-time 300 "$url/gvisor.tar.zstd" -o gvisor.tar.zstd
  curl -fsS --retry 3 --max-time 60 "$url/gvisor.tar.zstd.sha512" -o checksum
  sum=$(awk 'NR==1 {print $1}' checksum)
  printf '%s  gvisor.tar.zstd\\n' "$sum" | sha512sum --check -
  tar --zstd -xf gvisor.tar.zstd -C /usr/local/bin
fi
/usr/local/bin/runsc --version
if test "$(cat /proc/sys/net/ipv4/ip_forward)" != 1; then
  echo net.ipv4.ip_forward=1 >/etc/sysctl.d/90-harness-cloudhost.conf
  sysctl -p /etc/sysctl.d/90-harness-cloudhost.conf
fi
useradd --system --user-group --no-create-home --home-dir /var/lib/harness-transfer --shell /bin/sh --password '*' harness-transfer
install -d -o root -g root -m 0755 /var/lib/harness-transfer /var/lib/harness-transfer/.ssh
mkdir -m 0700 /etc/harness-cloudhost
install -m 0600 ca.pem host.pem host.key /etc/harness-cloudhost/
install -m 0755 harness-cloudhost /usr/local/bin/
install -D -m 0755 harness-client /usr/local/lib/harness-cloudhost/harness-client
install -m 0644 harness-cloudhost.service /etc/systemd/system/
install -d -m 0755 /etc/systemd/system/harness-cloudhost.service.d
cat >/etc/systemd/system/harness-cloudhost.service.d/remote.conf <<'SERVICE'
[Service]
ExecStart=
ExecStart=/usr/local/bin/harness-cloudhost -listen :9443 -cert /etc/harness-cloudhost/host.pem -key /etc/harness-cloudhost/host.key -client-ca /etc/harness-cloudhost/ca.pem
SERVICE
systemctl daemon-reload
systemctl enable --now harness-cloudhost.service
for step in $(seq 1 20); do
  systemctl is-active --quiet harness-cloudhost.service
  if ss -H -ltn 'sport = :9443' | grep -q .; then exit 0; fi
  sleep 0.5
done
exit 43`;

async function issue(dir: string, san: string) {
  const key = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"];
  const options = { cwd: dir, timeout: 30_000 };
  await execute("openssl", ["req", "-x509", "-days", "3651", ...key, "-keyout", "ca.key", "-out", "ca.pem",
    "-subj", "/CN=Harness CloudHost CA", "-addext", "basicConstraints=critical,CA:TRUE,pathlen:0",
    "-addext", "keyUsage=critical,keyCertSign,cRLSign"], options);
  for (const name of ["host", "client"]) {
    const usage = name === "host" ? "serverAuth\nsubjectAltName=" + san : "clientAuth";
    await writeFile(join(dir, "extensions"), "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=" + usage + "\n");
    await execute("openssl", ["req", "-new", ...key, "-keyout", name + ".key", "-out", name + ".csr", "-subj", "/CN=harness-" + name], options);
    await execute("openssl", ["x509", "-req", "-in", name + ".csr", "-CA", "ca.pem", "-CAkey", "ca.key",
      "-CAcreateserial", "-days", "3650", "-extfile", "extensions", "-out", name + ".pem"], options);
  }
}

async function runSetup(client: Client, file?: string, command = CHECK_HOST) {
  const failure = new ApiError("failed_precondition", "Hypervisor installation failed");
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      client.destroy();
      reject(failure);
    }, INSTALL_TIMEOUT_MS);
    const fail = () => {
      clearTimeout(timer);
      reject(failure);
    };
    client.exec(file ? INSTALL_COMMAND : command, (error, channel) => {
      if (error) return fail();
      const input = file ? createReadStream(file) : undefined;
      let exit: number | undefined;
      channel.on("error", fail);
      channel.on("exit", code => { exit = code; });
      channel.once("close", () => {
        clearTimeout(timer);
        input?.destroy();
        if (exit === 0) resolve();
        else if (exit === 41) reject(new ApiError("failed_precondition", "Use root on Debian or Ubuntu amd64 with systemd and cgroup v2"));
        else if (exit === 42) reject(new ApiError("conflict", "Hypervisor installation or transfer account already exists"));
        else fail();
      });
      channel.resume();
      channel.stderr.resume();
      if (!input) {
        channel.end();
        return;
      }
      input.once("error", () => {
        channel.destroy();
        fail();
      });
      input.pipe(channel);
    });
  });
}

/**
 * Installs a dedicated Hypervisor through an already pinned SSH transport.
 * @param client Authenticated connection owned by the caller.
 * @param address Verified bare hostname or IP used for TLS identity checks.
 * @param persist Durably stores the controller credentials before installing the service.
 * @returns Private controller credentials. The signing key is discarded.
 */
export async function bootstrap(
  client: Client,
  address: string,
  persist: (credentials: { origin: string; ca: string; cert: string; key: string }) => Promise<void>,
) {
  const ip = isIP(address);
  if (address.includes("%") || (!ip && (address.length > 253 || !address.split(".").every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part))))) {
    throw new ApiError("invalid_request", "Invalid Hypervisor hostname");
  }
  const origin = "https://" + (ip === 6 ? "[" + address + "]" : address) + ":9443";
  // A retry must not replace credentials for an already provisioned host.
  await runSetup(client);
  const dir = await mkdtemp(join(tmpdir(), "cloudhost-"));
  try {
    const source = process.env.HARNESS_CLOUDHOST_ASSETS || "/opt/harness/cloudhost";
    for (const file of ["harness-cloudhost", "harness-client", "harness-cloudhost.service"]) {
      await copyFile(join(source, file), join(dir, file));
    }
    await issue(dir, (ip ? "IP:" : "DNS:") + address);
    // Explicit allowlist keeps the client's private key and CA signing key off the host.
    await execute("tar", ["-cf", "install.tar", "harness-cloudhost", "harness-client", "harness-cloudhost.service", "ca.pem", "host.pem", "host.key"],
      { cwd: dir, env: { ...process.env, COPYFILE_DISABLE: "1" } });
    const credentials = {
      origin,
      ca: await readFile(join(dir, "ca.pem"), "utf8"),
      cert: await readFile(join(dir, "client.pem"), "utf8"),
      key: await readFile(join(dir, "client.key"), "utf8"),
    };
    await persist(credentials);
    await runSetup(client, join(dir, "install.tar"));
    return credentials;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("failed_precondition", "Could not prepare Hypervisor installation or save its credentials");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Uninstall only the standard Hypervisor service on an authenticated SSH session.
 * @param client Pinned root connection owned by the caller.
 * @param ca Dedicated registered CA, absent for a manual Unix socket installation.
 */
export async function uninstall(client: Client, ca?: string) {
  const identity = ca ? `test "$(sha256sum /etc/harness-cloudhost/ca.pem | cut -d ' ' -f1)" = "${sha256(ca)}"`
    : "test ! -e /etc/harness-cloudhost && test ! -e /etc/systemd/system/harness-cloudhost.service.d/remote.conf";
  const command = `set -eu
test "$(id -u)" = 0
exec 9>/run/harness-cloudhost-install.lock
flock -n 9
empty() {
  test ! -L "$1" || exit 1
  if test -e "$1"; then
    test -d "$1"
    contents=$(find "$1" -mindepth 1 -maxdepth 1 -print -quit)
    test -z "$contents"
  fi
}
empty /var/lib/harness-cloudhost
empty /run/harness-cloudhost/runsc
empty /run/harness-transfer
empty /var/lib/harness-transfer/.ssh
for dir in /etc/harness-cloudhost /etc/systemd/system/harness-cloudhost.service.d /usr/local/lib/harness-cloudhost /var/lib/harness-transfer /run/harness-cloudhost /run/harness-cloudhost/api; do
  test ! -L "$dir"
done
if getent passwd harness-transfer >/dev/null; then
  test "$(getent passwd harness-transfer | cut -d: -f6)" = /var/lib/harness-transfer
fi
unit=/etc/systemd/system/harness-cloudhost.service
if test -e "$unit" || test -e /etc/harness-cloudhost/ca.pem; then
  ${identity}
else
  test ! -e /usr/local/bin/harness-cloudhost
  test ! -e /etc/harness-cloudhost/host.key
  test ! -e /usr/local/lib/harness-cloudhost/harness-client
  test ! -e /etc/systemd/system/harness-cloudhost.service.d/remote.conf
  exit 0
fi
if test -e "$unit"; then
  test ! -L "$unit"
  grep -qx 'ExecStart=/usr/local/bin/harness-cloudhost' "$unit"
  systemctl disable --now harness-cloudhost.service
fi
empty /var/lib/harness-cloudhost
if getent passwd harness-transfer >/dev/null; then
  userdel harness-transfer
  if getent group harness-transfer >/dev/null; then groupdel harness-transfer; fi
fi
rm -f /usr/local/bin/harness-cloudhost /usr/local/lib/harness-cloudhost/harness-client
rm -f /etc/systemd/system/harness-cloudhost.service.d/remote.conf /etc/harness-cloudhost/host.key /etc/harness-cloudhost/host.pem
if test -S /run/harness-cloudhost/api/host.sock; then rm -f /run/harness-cloudhost/api/host.sock; fi
if test -f /etc/sysctl.d/90-harness-cloudhost.conf && test "$(cat /etc/sysctl.d/90-harness-cloudhost.conf)" = net.ipv4.ip_forward=1; then
  rm -f /etc/sysctl.d/90-harness-cloudhost.conf
fi
for dir in /var/lib/harness-transfer/.ssh /var/lib/harness-transfer /run/harness-transfer /var/lib/harness-cloudhost /usr/local/lib/harness-cloudhost /run/harness-cloudhost/runsc /run/harness-cloudhost/api /run/harness-cloudhost /etc/systemd/system/harness-cloudhost.service.d; do
  if test -d "$dir"; then rmdir "$dir"; fi
done
rm -f "$unit"
systemctl daemon-reload
rm -f /etc/harness-cloudhost/ca.pem
if test -d /etc/harness-cloudhost; then rmdir /etc/harness-cloudhost; fi`;
  await runSetup(client, undefined, command);
}

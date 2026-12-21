# Harness Hypervisor

A Linux amd64 service for persistent gVisor instances. The Harness server calls
the private HostService over a Unix socket on this server or mutual TLS on an
external host. Only the server should have access. The service runs as root.
Guest commands, SSH passwords and arbitrary client images are never accepted.

## Build

From this directory, with Go 1.26.3 or later:

```sh
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -o harness-cloudhost ./cmd/cloudhost
(cd ../client && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o ../cloudhost/harness-client ./cmd/harness-client)
go test ./...
GOOS=linux GOARCH=amd64 go vet ./...
```

Regenerate the private Go and server TypeScript bindings with `buf generate`
here after installing the repository's protobuf plugins. The public protocol
lives separately in `proto/harness/cloud/v1` at the repository root.

## Host setup

Install [runsc](https://gvisor.dev/docs/user_guide/install/) at
`/usr/local/bin/runsc`. Install skopeo, umoci, util-linux, e2fsprogs,
iproute2, nftables and openssh-client. The host needs loop devices, cgroup v2 CPU and memory
controllers, IPv4 forwarding and outbound registry access. Check the host
firewall before starting instances. If Docker supplies a DOCKER-USER chain,
Hypervisor adds one outbound rule and one rule for established or related replies,
both scoped to the instance IP and interface. Existing rules in that chain
take precedence. An ACCEPT there bypasses subsequent FORWARD rules. The
per-instance nftables deny rules run first. Stop and Delete remove the tagged
rules. The global forwarding policy remains unchanged.

### Memory pressure and crash recovery

The instance RAM limit includes gVisor overhead. Hypervisor samples memory
every 25 ms. When anonymous memory and shmem together reach 90% of
`memory.max`, it selects the guest process with the largest resident set,
excluding PID 1 and the measuring shell. It checks pressure again before
signalling that guest PID through runsc. Ordinary disk cache alone does not
trigger a kill. At most one process is terminated per second. This can lose
unsaved work. The cgroup throttles allocations at 93.75% (`memory.high`).
If a process scan times out under pressure, Hypervisor lifts only the soft
throttle for two seconds so the sandbox can make progress. A sudden allocation
can still exhaust the hard limit and kill the sandbox.

Hypervisor checks watched instances together every two seconds. After an
unexpected exit it reuses the existing disk, network policy, resource limits
and normal workspace restore path. Repeated failures back off up to one
minute. Process memory is lost. Container restart information is limited to the last
workspace snapshot. Files already written to the disk persist. Stop and Delete cancel local supervision. On daemon startup
only live instances are adopted. Harness reconciles desired state separately,
including after a host reboot.

### Disk limits and space reclamation

Hypervisor applies `-disk-mibps 100 -disk-iops 500` to each instance separately.
Read and write directions each get the full allowance. These limits apply to
block requests on the instance loop device, so cached reads and merged writes
can produce different application-level rates. Enable the cgroup v2 io
controller for child cgroups. If Hypervisor cannot apply and verify `io.max`,
it logs a warning and allows startup. Restarting Hypervisor reapplies the
settings to running instances.

Install `fstrim` (util-linux). Hypervisor trims mounted instance filesystems
every 15 minutes (`-trim-interval 15m`) and before orderly unmount.
Deleted blocks can remain allocated in the sparse file until the next trim.
Trim failures are logged and do not prevent unmount.

### Instance internet access

Upgrade Hypervisor before placing instances with internet access disabled.
Inspect advertises `supportsInternetPolicy`. Existing instances and new
instances default to online. Omitting `allowInternet` on an update preserves
the previous setting. An editor can change it without restarting the instance.
Hypervisor atomically replaces the instance's nftables rules. Loopback remains
available while offline.

For a new OS with selected software, Hypervisor allows outbound traffic for
the initial install, then restores the requested policy even if installation
fails. This also applies to a fresh disk during OS replacement. To install
additional software later, enable internet access and save first. Disable it
again after the installation completes if needed.

```sh
install -m 0755 harness-cloudhost /usr/local/bin/
install -D -m 0755 harness-client /usr/local/lib/harness-cloudhost/harness-client
install -m 0644 deploy/harness-cloudhost.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now harness-cloudhost.service
curl --unix-socket /run/harness-cloudhost/api/host.sock \
  -H 'Content-Type: application/json' -d '{}' \
  http://localhost/harness.cloudhost.v1.HostService/Inspect
```

Bind only `/run/harness-cloudhost/api` at the same path in the server
container. Grant the server process group access to this directory and the
socket using a dedicated group shared with the container. Keep the instance
state directory private to root. Use `HARNESS_CLOUD_HOST_SOCKET` to override
the path inside Harness. The container must see the socket directory across
service restarts.

For an external host override ExecStart to pass `-listen IP:PORT`, `-cert`,
`-key` and `-client-ca` with absolute PEM paths. Use a dedicated client CA for
the control plane. Each client certificate signed by it has full host access.
The TLS listener replaces the Unix listener. Restrict ingress to Harness.

## Automatic installation on an external host

Use a clean Debian or Ubuntu amd64 machine with systemd, cgroup v2 and
loop-device support. Allow the Harness server to reach SSH and TCP 9443.
Restrict TCP 9443 to the Harness server. The installer checks that the
OpenSSH client is present after installing dependencies and leaves inbound
firewall rules to the administrator.

In Cloud machines, enter the host address, compare the SSH fingerprint
with one obtained independently, then confirm and supply root credentials.
The verified SSH session uploads the amd64 binary, unit, host certificate,
host key and public CA certificate. The client key and signing key stay
off the remote host. Each installation gets a dedicated CA and a server
certificate with the entered IP address or DNS name as its SAN. Use that
same address for subsequent connections. Certificates last ten years.
Re-enrol with fresh credentials before expiry. The ephemeral CA signing
key is discarded after issuance.

The installer uses apt for dependencies. If runsc is missing, it fetches
the current [gVisor release](https://gvisor.dev/docs/user_guide/install/),
checks the archive against its published SHA-512 checksum and installs
the runtime with its sidecar binaries. If IPv4 forwarding is disabled, it
enables it through `/etc/sysctl.d/90-harness-cloudhost.conf`. The systemd
drop-in configures mutual TLS on TCP 9443. Re-running the installer against
an existing Hypervisor unit or key directory fails to avoid overwriting
another installation.

The Harness server image includes the assets in `/opt/harness/cloudhost`.
When running the server from source, point `HARNESS_CLOUDHOST_ASSETS` at
a directory containing Linux amd64 `harness-cloudhost`, `harness-client` and
`harness-cloudhost.service`. Install OpenSSL and tar on the controller.

## Updating existing hosts

Existing installations require a manual upgrade. Wait for provisioning and
transfers to finish. Copy both Linux amd64 binaries from the matching server
image under `/opt/harness/cloudhost/` or build them as shown above. On each
host run the following as root, preserving its existing certificates,
systemd drop-in and instance storage.

```sh
install -D -m 0755 harness-client /usr/local/lib/harness-cloudhost/harness-client.new
mv /usr/local/lib/harness-cloudhost/harness-client.new /usr/local/lib/harness-cloudhost/harness-client
install -m 0755 harness-cloudhost /usr/local/bin/harness-cloudhost.new
mv /usr/local/bin/harness-cloudhost.new /usr/local/bin/harness-cloudhost
systemctl restart harness-cloudhost.service
systemctl is-active harness-cloudhost.service
```

Hypervisor advertises support for browser previews, SSH and Podman via
`Inspect`. The server checks host capabilities before using these features.
Allow WebSocket upgrades at `/api/cloud/preview` and `/api/cloud/ssh` on the
Harness reverse proxy. Keep the internal Hypervisor connection private.

## User workspaces

On connection, Harness resolves the assigned user's stable ID to a guest
account. Renaming a login preserves its UID, home and subordinate ID ranges.
Each user has a separate network namespace and can reuse the same loopback
port. In a bound session, the desktop browser reaches that user's service at
`http://<instance-name>.harness.host:<port>` through the preview tunnel.

Hypervisor starts the SSH server over standard I/O inside the workspace.
It accepts only the Harness client launch and its dedicated forwards.
There is no guest SSH listener. Keep the desktop connected for reverse RPC
calls, including device-owned models and browser tools. The current ACP
launchers cannot confine local filesystem and terminal access to a guest.

Each Podman workspace watches container events and refreshes its restart
list from the user's running containers. A 30-second reconciliation covers
missed events. Hypervisor also refreshes the list before a controlled stop.
The last successful list stays on the instance disk across crashes. A crash
before a start or stop reaches the disk can leave that change out of the list.

On recovery Hypervisor recreates each user's network namespace and Podman
service, skips deleted IDs and starts the saved containers in creation order.
After a host reboot the Harness server requests instance startup through
`Ensure`. Hypervisor does not infer desired instance state from disks alone.
For existing instances, reconnect each user or do a controlled restart after
upgrading Hypervisor to activate monitoring. On Debian 13 the Podman recipe
selects guest `iptables-legacy` if the default frontend cannot initialize.

## Direct disk transfers

Allow SSH between participating hosts. The source sends the disk directly
to the destination's existing OpenSSH server. The installer creates the
dedicated system account `harness-transfer` on external hosts. For local
installation, run these commands once as root on a clean Debian or Ubuntu
host with OpenSSH installed. Stop if the user, group or home already exists.

```sh
useradd --system --user-group --no-create-home --home-dir /var/lib/harness-transfer \
  --shell /bin/sh --password '*' harness-transfer
install -d -o root -g root -m 0755 /var/lib/harness-transfer /var/lib/harness-transfer/.ssh
```

The password hash disables password login. OpenSSH needs the shell to run
the forced command for receiving a disk. Permit certificate authentication
for this account. Keep the home and `.ssh` owned by root. Hypervisor manages
`authorized_keys` for restricted certificate access. Do not add other keys
or grant the account additional permissions.

For every check or transfer the receiving host issues an ephemeral SSH
certificate for one forced command. Its dedicated account trusts only the
temporary CA. The trust entry is removed on use, cancellation, expiry or
service recovery. A check certificate lasts 30 seconds and a transfer
certificate lasts at most two minutes. An established transfer can run
for up to two hours. The sender pins the destination Ed25519 host key
reported through HostService.

Harness checks every proposed SSH route before stopping the first
instance. If the check fails, the instance stays on its original host.
`HARNESS_CLOUD_TRANSFER_ADDRESS` is optional. Set it on the Harness server
to override the address peers use to reach the built-in host when the
automatically selected address is unreachable.

Only allocated disk extents travel over SSH. The receiver validates the
manifest, offsets, logical size and SHA-256 digest before publishing the
disk. Harness switches placement after all destination instances start.
Until that switch, a failed transfer discards only the disks bearing its
operation ID and restarts the original instances. After the switch,
recovery retries source cleanup without reverting placement.

## Lifecycle

Ensure accepts a lowercase instance ID, an allowlisted image ID and positive
CPU, RAM and disk limits. The first call unpacks an official linux/amd64 image
pinned by digest. A repeat starts a stopped sandbox with the same rootfs or
grows the mounted ext4 filesystem. CPU and RAM changes update the host's
cgroup v2 limits in place, preserving the sandbox PID. A RAM decrease briefly
freezes guest processes while checking charged memory and applying the limit.
Requests below current usage fail before disk growth. A separate thaw helper
releases the guest if Hypervisor exits during the check. Both limits are read
back before disk growth, and the guest runs during filesystem resizing.
The kernel enforces the new limits even when guest tools cache the original
CPU count or memory size.

If a subsequent step fails, Hypervisor attempts to restore the old CPU and
RAM limits. Rollback skips an unsafe RAM decrease if usage has already grown
past the previous limit. Disk growth is irreversible. Retry the requested
limits after an interrupted resize to reconcile the disk and manifest. Stop
removes the network and unmounts the volume. Delete permanently removes its
files. The service does not automatically start stopped guests on boot.

Reinstallation requires an expiring confirmation and space for both
disks. The previous disk is retained until the new system starts and
its selected software passes verification. Repeating a completed operation
ID cannot erase the replacement. Adding software to the current system
executes fixed recipes inside the guest. A failed additive installation
can leave some packages installed. Clients cannot supply scripts.

The sparse disk ceiling does not reserve physical storage. Admission must
account for full disk limits and keep space for the host. Status reports
allocated disk image blocks, which can include filesystem overhead. Running
instances also report cumulative CPU time in microseconds and current charged
memory in bytes when the corresponding cgroup counters are readable. The
network uses a separate namespace, gVisor netstack, IPv4 masquerading and
per-instance nftables rules. Address collisions fail placement.

## Integration checks

Only on a disposable Linux host with these prerequisites, run the following
as root. The network test contacts a public IP.

```sh
HARNESS_TEST_LOOP=1 HARNESS_NETWORK_TEST=1 go test -count=1 ./...
```

Run `deploy/smoke.sh` on a disposable host for all four pinned images. It
checks live CPU and RAM changes with a stable sandbox PID, disk growth,
rejected disk shrink, DNS, outbound TCP and restart
persistence. To exercise the full control plane, run the server's
`test/cloud-recovery.test.ts` with `HARNESS_TEST_CLOUD_SOCKET` pointing at
an isolated test service. The test uses a temporary file-backed PGlite
database, provisions a real instance and removes it afterwards.

Set `HARNESS_TEST_SOFTWARE=1` when running the smoke script to check
in-place tool installation, a Debian 12 to 13 reinstall and idempotent
confirmation. Allow 10 GiB per disk and space for the previous disk.
The opt-in `HARNESS_TEST_SSH_TRANSFER=1` Go integration test requires
an isolated disposable Docker container with a running OpenSSH server,
the transfer account, an installed Hypervisor binary and no running guests.

// Package software provisions only fixed, host-owned recipes inside a guest.
package software

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"syscall"
	"time"
)

type recipe struct {
	packages string
	install  string
	verify   string
}

// Workspace prerequisites are installed by the host, never selected by an API caller.
var workspace = map[string]recipe{
	"workspace": {
		packages: "slirp4netns iproute2 util-linux passwd python3 procps tini ca-certificates uidmap curl",
		verify:   workspaceCheck,
	},
}

const workspaceCheck = `slirp4netns --version && ip -V && unshare --version && setpriv --version &&
command -v useradd && command -v groupadd && command -v passwd && python3 --version &&
ps --version && tini --version && test -s /etc/ssl/certs/ca-certificates.crt &&
command -v newuidmap && command -v newgidmap && curl --version`

var recipes = map[string]recipe{
	"podman": {
		packages: "podman docker-cli docker-compose python3 crun slirp4netns passt uidmap ca-certificates curl iproute2 procps gcc libc6-dev netavark aardvark-dns iptables dnsmasq-base tini",
		// Debian defaults to nft, which gVisor cannot initialize.
		install: `if ! iptables --version >/dev/null 2>&1; then
    update-alternatives --set iptables /usr/sbin/iptables-legacy
fi`,
		verify: workspaceCheck + ` && /usr/bin/podman --version && /usr/bin/docker --version &&
/usr/bin/docker-compose version && crun --version && command -v pasta && command -v passt &&
gcc --version && test -f /usr/include/stdlib.h && iptables --version && dnsmasq --version &&
test -x /usr/lib/podman/netavark && test -x /usr/lib/podman/aardvark-dns`,
	},
	"cli":      {"git git-lfs curl jq ripgrep tmux", "", "git --version && git lfs version && curl --version && jq --version && rg --version && tmux -V"},
	"cpp":      {"build-essential clang cmake ninja-build gdb", "", "gcc --version && g++ --version && clang --version && cmake --version && ninja --version && gdb --version"},
	"go":       {"golang-go gopls delve git build-essential", "", "go version && gofmt -h && gopls version && dlv version"},
	"java":     {"default-jdk-headless maven gradle", "", "javac -version && mvn -version && gradle --version"},
	"php":      {"php-cli composer phpunit", "", "php --version && composer --version && phpunit --version"},
	"ruby":     {"ruby-full bundler build-essential", "", "ruby --version && bundle --version && gem --version"},
	"database": {"postgresql-client default-mysql-client redis-tools sqlite3", "", "psql --version && mysql --version && redis-cli --version && sqlite3 --version"},
	"python":   {"python3 python3-pip python3-venv python3-dev python3-pytest build-essential", python, "python3 --version && python3 -m pip --version && python3 -m venv --help && uv --version && ruff --version && pytest --version"},
	"js":       {"curl xz-utils libstdc++6", javascript, "volta --version && node --version && npm --version && pnpm --version && bun --version && tsc --version"},
	"rust":     {"curl build-essential pkg-config libssl-dev", rust, "rustup --version && rustc --version && cargo --version && rustfmt --version && cargo clippy --version"},
	"dotnet":   {"curl libicu-dev libssl-dev zlib1g", dotnet, "dotnet --version && dotnet nuget --version"},
}

var instanceID = regexp.MustCompile("^[a-z0-9][a-z0-9_-]{0,62}$")

// Validate rejects unsupported bundles and repeated IDs before any work starts.
func Validate(ids []string) error {
	seen := make(map[string]bool)
	for _, id := range ids {
		if _, ok := recipes[id]; !ok || seen[id] {
			return errors.New("invalid software selection")
		}
		seen[id] = true
	}
	return nil
}

// InstallWorkspace ensures the host-managed workspace dependencies are usable
// inside a freshly provisioned instance. It does not install optional bundles.
func InstallWorkspace(ctx context.Context, id string) error {
	return install(ctx, id, []string{"workspace"}, workspace)
}

// Install verifies the requested toolchains and repairs missing ones inside
// the running instance. The caller owns the lifecycle lock for this guest.
func Install(ctx context.Context, id string, ids []string) error {
	if err := Validate(ids); err != nil {
		return err
	}
	return install(ctx, id, ids, recipes)
}

func install(ctx context.Context, id string, ids []string, catalog map[string]recipe) error {
	if !instanceID.MatchString(id) {
		return errors.New("invalid instance ID")
	}
	if len(ids) == 0 {
		return nil
	}
	cmd := command(ctx, id, script(ids, catalog))
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("installing guest software: %w", err)
	}
	return nil
}

func command(ctx context.Context, id, body string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, "/usr/local/bin/runsc",
		"--root=/run/harness-cloudhost/runsc", "--platform=systrap", "--network=sandbox", "--overlay2=none",
		"exec", "--user=0:0", "--cwd=/", "--cap=CAP_CHOWN", "--cap=CAP_DAC_OVERRIDE", "--cap=CAP_FOWNER",
		"--cap=CAP_FSETID", "--cap=CAP_SETUID", "--cap=CAP_SETGID", "--cap=CAP_SETFCAP",
		id, "/usr/bin/env", "-i", "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
		"HOME=/root", "LC_ALL=C.UTF-8", "DEBIAN_FRONTEND=noninteractive", "TZ=Etc/UTC", "/bin/sh", "-ec", body)
	cmd.Env = []string{"PATH=/usr/sbin:/usr/bin:/sbin:/bin"}
	// Give runsc a private process group and a pipe, never the service's
	// journal socket. Bound the wait if a descendant retains that pipe.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Stderr = struct{ io.Writer }{os.Stderr}
	cmd.WaitDelay = 5 * time.Second
	return cmd
}

func script(ids []string, catalog map[string]recipe) string {
	var b strings.Builder
	b.WriteString(header)
	for _, id := range ids {
		r := catalog[id]
		fmt.Fprintf(&b, "if ! ( %s ) >/dev/null 2>&1; then\n  packages=\"$packages %s\"\n  need_%s=1\nfi\n", r.verify, r.packages, id)
	}
	b.WriteString(apt)
	for _, id := range ids {
		r := catalog[id]
		if r.install != "" {
			fmt.Fprintf(&b, "if [ -n \"$need_%s\" ]; then\n%s\nfi\n", id, r.install)
		}
		fmt.Fprintf(&b, "( %s ) >/dev/null || { echo 'failed to verify %s' >&2; exit 1; }\n", r.verify, id)
	}
	return b.String()
}

const header = `
umask 022
cd /
packages=
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
`

const apt = `
[ -n "$packages" ] || exit 0
apt-get -q -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update
apt-get -q -y --no-install-recommends --no-remove install ca-certificates $packages
apt-get clean
rm -rf /var/lib/apt/lists/*
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
fetch() {
  curl --proto '=https' --proto-redir '=https' --retry 3 -fsSL "$1" -o "$2"
  printf '%s  %s\n' "$3" "$2" | "$4" -c -
}
`

const python = `
python3 -m venv /opt/harness-python
cat > requirements.txt <<'WHEELS'
uv==0.14.0 --hash=sha256:db600d1278ae358b79cad74f956e1e147a9d234303dbf67c2749bb9f0446bb66
ruff==0.17.8 --hash=sha256:c7bd5ecaa7d7546b337e0219be60a935b1bb9ef390fa337c7879b691bc022824
WHEELS
/opt/harness-python/bin/pip install --disable-pip-version-check --only-binary=:all: --no-deps --require-hashes -r requirements.txt
for tool in uv uvx ruff; do ln -sfn /opt/harness-python/bin/$tool /usr/local/bin/$tool; done
`

const javascript = `
fetch https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-x64.tar.xz node.tar.xz e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17 sha256sum
tar --no-same-owner --no-overwrite-dir -xJf node.tar.xz -C /usr/local --strip-components=1
fetch https://github.com/volta-cli/volta/releases/download/v2.0.2/volta-2.0.2-linux.tar.gz volta.tar.gz 6cec054c911fb925b629a09455775af6e95dc0f5694a4c28b63979ab9ef18037 sha256sum
tar --no-same-owner --no-overwrite-dir -xzf volta.tar.gz -C /usr/local/bin
npm install --global --registry=https://registry.npmjs.org --ignore-scripts --no-audit --no-fund pnpm@12.30.1 typescript@7.1.2 @oven/bun-linux-x64@1.5.0
ln -sfn /usr/local/lib/node_modules/@oven/bun-linux-x64/bin/bun /usr/local/bin/bun
`

const rust = `
fetch https://static.rust-lang.org/rustup/archive/1.29.4/x86_64-unknown-linux-gnu/rustup-init rustup-init dd881cd289f588cae10e098b675fe77e2dc66cba7246a2ef2381f33a0f363c13 sha256sum
chmod 755 rustup-init
RUSTUP_HOME=/opt/rustup CARGO_HOME=/opt/cargo ./rustup-init -y --no-modify-path --profile minimal --component rustfmt,clippy
for tool in rustup rustc rustdoc cargo rustfmt cargo-fmt clippy-driver cargo-clippy; do
  printf '#!/bin/sh\nexport RUSTUP_HOME=/opt/rustup\nexec /opt/cargo/bin/%s "$@"\n' "$tool" > /usr/local/bin/$tool
  chmod 755 /usr/local/bin/$tool
done
`

const dotnet = `
fetch https://builds.dotnet.microsoft.com/dotnet/Sdk/10.0.405/dotnet-sdk-10.0.405-linux-x64.tar.gz dotnet.tar.gz 04194d97c08e371b9a91fa0617ad23dc6b228d3f7c776201c01af1433d569f95f3f30c88c6617c3bbc70f54eb8b4c4333a8b02bdb3ec80fb684dce54e2a37da5 sha512sum
mkdir -p /opt/dotnet
tar -xzf dotnet.tar.gz -C /opt/dotnet
ln -sfn /opt/dotnet/dotnet /usr/local/bin/dotnet
`

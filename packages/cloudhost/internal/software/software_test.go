package software

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

var bundles = []string{"python", "js", "rust", "go", "cpp", "java", "ruby", "php", "dotnet", "database", "cli", "podman"}

func TestAllowlist(t *testing.T) {
	if err := Validate(bundles); err != nil || len(recipes) != len(bundles) {
		t.Fatal(err, len(recipes))
	}
	for _, invalid := range [][]string{{"workspace"}, {"docker"}, {"cli", "cli"}, {"php", "custom"}, {"cli; echo hi"}, {""}, {"--privileged"}} {
		if Validate(invalid) == nil || Install(t.Context(), "guest", invalid) == nil {
			t.Fatalf("accepted %v", invalid)
		}
	}
	for _, id := range []string{"", "--root=/", "../x", "a b", "x/../a"} {
		if err := Install(t.Context(), id, nil); err == nil {
			t.Fatal(id)
		}
	}
	if err := Install(t.Context(), "guest", nil); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := Install(ctx, "guest", []string{"cli"}); err == nil {
		t.Fatal("accepted canceled context")
	}
}

func TestGuestExec(t *testing.T) {
	t.Setenv("HARNESS_SECRET", "not-for-guests")
	shell := script(bundles, recipes)
	cmd := command(t.Context(), "test_guest", shell)
	if cmd.Path != "/usr/local/bin/runsc" || len(cmd.Env) != 1 || !strings.HasPrefix(cmd.Env[0], "PATH=") {
		t.Fatal(cmd.Path, cmd.Env)
	}
	if cmd.SysProcAttr == nil || !cmd.SysProcAttr.Setpgid || cmd.WaitDelay <= 0 || cmd.Stderr == nil {
		t.Fatal("runsc must use a private process group and bounded stderr forwarding")
	}
	if _, inherited := cmd.Stderr.(*os.File); inherited || cmd.Stdout != nil || cmd.Stdin != nil {
		t.Fatal("runsc inherited service stdio")
	}
	i := slices.Index(cmd.Args, "test_guest")
	if i < 0 || cmd.Args[i+1] != "/usr/bin/env" || cmd.Args[i+2] != "-i" || cmd.Args[len(cmd.Args)-1] != shell {
		t.Fatal("unexpected exec arguments")
	}
	for _, fragment := range []string{"HARNESS_SECRET", "CAP_SYS_ADMIN", "CAP_NET_ADMIN", "--privileged", "--allow-unauthenticated", "--allow-insecure-repositories"} {
		if strings.Contains(strings.Join(cmd.Args, " "), fragment) {
			t.Fatal(fragment)
		}
	}
	if n := strings.Count(shell, " install ca-certificates "); n != 1 {
		t.Fatalf("package installs: %d", n)
	}
	if out, err := exec.Command("/bin/sh", "-n", "-c", shell).CombinedOutput(); err != nil {
		t.Fatal(err, string(out))
	}
	for _, id := range bundles {
		r := recipes[id]
		if r.verify == "" || strings.Count(shell, r.verify) != 2 {
			t.Fatal("missing pre/post verification", id)
		}
	}
}

func TestIdempotentCLI(t *testing.T) {
	// Run with an isolated PATH and inert package manager so test failures cannot install anything.
	bin := t.TempDir()
	fake := func(name, body string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(bin, name), []byte("#!/bin/sh\n"+body+"\n"), 0700); err != nil {
			t.Fatal(err)
		}
	}
	fake("apt-get", "echo attempted >&2; exit 1")
	for _, tool := range []string{"git", "curl", "jq", "rg", "tmux"} {
		fake(tool, "exit 0")
	}
	run := func() (string, error) {
		cmd := exec.Command("/bin/sh", "-ec", script([]string{"cli"}, recipes))
		cmd.Env = []string{"PATH=" + bin}
		out, err := cmd.CombinedOutput()
		return string(out), err
	}
	if out, err := run(); err != nil || out != "" {
		t.Fatal(out, err)
	}
	fake("git", `test "$1" != lfs`)
	if out, err := run(); err == nil || !strings.Contains(out, "attempted") {
		t.Fatal("missing git-lfs was not detected", out, err)
	}
}

func TestWorkspace(t *testing.T) {
	if InstallWorkspace(t.Context(), "--root=/") == nil {
		t.Fatal("invalid ID accepted")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if InstallWorkspace(ctx, "guest") == nil {
		t.Fatal("cancellation ignored")
	}
	shell := script([]string{"workspace"}, workspace)
	if out, err := exec.Command("/bin/sh", "-n", "-c", shell).CombinedOutput(); err != nil {
		t.Fatal(string(out), err)
	}
	if strings.Contains(shell, "podman") || strings.Contains(shell, "docker") {
		t.Fatal("optional runtime in workspace")
	}
	if strings.Count(shell, workspaceCheck) != 2 {
		t.Fatal("missing workspace verification")
	}
	for _, p := range []string{"slirp4netns", "iproute2", "util-linux", "passwd", "python3", "procps", "tini", "ca-certificates", "uidmap", "curl"} {
		if !slices.Contains(strings.Fields(workspace["workspace"].packages), p) {
			t.Fatal(p)
		}
	}
}

func TestPodman(t *testing.T) {
	packages := strings.Fields(recipes["podman"].packages)
	for _, p := range []string{"podman", "docker-cli", "docker-compose", "python3", "crun", "slirp4netns", "passt", "uidmap", "ca-certificates", "curl", "iproute2", "procps", "gcc", "libc6-dev", "netavark", "aardvark-dns", "iptables", "dnsmasq-base", "tini"} {
		if !slices.Contains(packages, p) {
			t.Fatal(p)
		}
	}
	for _, p := range []string{"docker", "docker.io", "docker-ce", "dockerd"} {
		if slices.Contains(packages, p) {
			t.Fatal("unexpected Docker engine", p)
		}
	}
}

func TestPodmanIptablesFallback(t *testing.T) {
	bin := t.TempDir()
	for name, body := range map[string]string{
		"iptables":            "test \"$1\" = --version && test \"$SUPPORTED\" = yes",
		"update-alternatives": "echo \"$@\"",
	} {
		if err := os.WriteFile(filepath.Join(bin, name), []byte("#!/bin/sh\n"+body+"\n"), 0700); err != nil {
			t.Fatal(err)
		}
	}
	for supported, want := range map[string]string{"yes": "", "no": "--set iptables /usr/sbin/iptables-legacy\n"} {
		cmd := exec.Command("/bin/sh", "-ec", recipes["podman"].install)
		cmd.Env = []string{"PATH=" + bin, "SUPPORTED=" + supported}
		if out, err := cmd.CombinedOutput(); err != nil || string(out) != want {
			t.Fatal(string(out), err)
		}
	}
}

func TestJavaScriptPreservesClientDirectory(t *testing.T) {
	for _, archive := range []string{"node.tar.xz", "volta.tar.gz"} {
		found := false
		for _, line := range strings.Split(javascript, "\n") {
			if strings.HasPrefix(line, "tar ") && strings.Contains(line, archive) {
				found = strings.Contains(line, "--no-same-owner") && strings.Contains(line, "--no-overwrite-dir")
			}
		}
		if !found {
			t.Errorf("%s must preserve system directory ownership", archive)
		}
	}
}

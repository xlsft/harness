// Package workspace runs fixed account and session operations inside a sandbox.
package workspace

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"errors"
	"os/exec"
	"regexp"
	"strings"
	"syscall"
	"time"
)

//go:embed workspace.sh
var shell string

//go:embed account.py
var account string

//go:embed podman.sh
var podman string

//go:embed containers.py
var containers string

var script = strings.NewReplacer("##ACCOUNT##", account, "##PODMAN##", podman, "##CONTAINERS##", containers).Replace(shell)

var instancePattern = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,62}$`)
var loginPattern = regexp.MustCompile(`^[a-z_][a-z0-9_-]{0,31}$`)

// ValidUser checks the caller's opaque identity and requested Linux login.
// The guest also verifies existing account ownership on every ensure.
func ValidUser(userID, login string) bool {
	return validID(userID) && login != "root" && loginPattern.MatchString(login)
}

func validID(userID string) bool {
	return strings.TrimSpace(userID) != "" && len(userID) <= 1024 && !strings.ContainsRune(userID, 0)
}

func build(ctx context.Context, id, action, userID string, args ...string) (*exec.Cmd, error) {
	if !instancePattern.MatchString(id) {
		return nil, errors.New("invalid sandbox ID")
	}
	argv := []string{
		"--root=/run/harness-cloudhost/runsc", "--platform=systrap", "--network=sandbox", "--overlay2=none",
		"exec", "--user=0:0", "--cwd=/",
		"--cap=CAP_SYS_ADMIN", "--cap=CAP_NET_ADMIN", "--cap=CAP_NET_BIND_SERVICE",
		"--cap=CAP_SETPCAP", "--cap=CAP_SETUID", "--cap=CAP_SETGID", "--cap=CAP_DAC_OVERRIDE", "--cap=CAP_CHOWN", "--cap=CAP_FOWNER",
		id, "/usr/bin/env", "-i", "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
		"HOME=/root", "LC_ALL=C.UTF-8", "/bin/bash", "-ec", script, "--", action,
	}
	if userID != "" {
		digest := sha256.Sum256([]byte(userID))
		argv = append(argv, hex.EncodeToString(digest[:]))
	}
	cmd := exec.CommandContext(ctx, "/usr/local/bin/runsc", append(argv, args...)...)
	cmd.Env = []string{"PATH=/usr/sbin:/usr/bin:/sbin:/bin"}
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.WaitDelay = 5 * time.Second
	return cmd, nil
}

// Command prepares an interactive guest process under an already bound identity.
// The caller owns stdin, stdout, cancellation and waiting for the child.
func Command(ctx context.Context, instanceID, userID string, args ...string) (*exec.Cmd, error) {
	if !validID(userID) || len(args) == 0 || args[0] == "" {
		return nil, errors.New("invalid workspace command")
	}
	return build(ctx, instanceID, "command", userID, args...)
}

func run(ctx context.Context, id, action, userID string, args ...string) error {
	cmd, err := build(ctx, id, action, userID, args...)
	if err != nil {
		return err
	}
	if err = cmd.Run(); err != nil && ctx.Err() != nil {
		return ctx.Err()
	}
	return err
}

// Ensure creates or confirms the guest account matching the Harness user.
func Ensure(ctx context.Context, instanceID, userID, login string) error {
	if !ValidUser(userID, login) {
		return errors.New("invalid workspace identity")
	}
	return run(ctx, instanceID, "ensure", userID, login)
}

// Restore resumes configured guest workspaces after a sandbox start.
func Restore(ctx context.Context, instanceID string) error {
	return run(ctx, instanceID, "restore", "")
}

// Snapshot prepares provisioned guest workspaces for a controlled stop.
func Snapshot(ctx context.Context, instanceID string) error {
	return run(ctx, instanceID, "snapshot", "")
}

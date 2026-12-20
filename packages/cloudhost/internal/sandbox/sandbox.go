// Package sandbox owns the OCI bundle and the runsc lifecycle of an instance.
// The caller serializes changes to each instance and owns its disk and network.
package sandbox

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"syscall"
	"time"
)

const (
	binary    = "/usr/local/bin/runsc"
	stateRoot = "/run/harness-cloudhost/runsc"
	period    = 100000
)

var validID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$`)
var validNetwork = regexp.MustCompile(`^(/var)?/run/netns/[a-zA-Z0-9][a-zA-Z0-9_.-]*$`)

func command(ctx context.Context, args ...string) *exec.Cmd {
	opts := []string{"--root=" + stateRoot, "--platform=systrap", "--network=sandbox", "--overlay2=none", "--ignore-cgroups=false"}
	cmd := exec.CommandContext(ctx, binary, append(opts, args...)...)
	// Keep runsc outside the service's process group. Detached sandboxes
	// must never inherit cloudhost's journal socket or hold its pipes.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Env = []string{"PATH=/usr/sbin:/usr/bin:/sbin:/bin"}
	return cmd
}

func bundle(id, netns string, cpu, ramGiB uint32) ([]byte, error) {
	if !validID.MatchString(id) || !validNetwork.MatchString(netns) || cpu == 0 || ramGiB == 0 {
		return nil, errors.New("invalid sandbox identity, network or resource limit")
	}
	type object = map[string]any
	return json.Marshal(object{
		"ociVersion": "1.0.2",
		"root":       object{"path": "rootfs", "readonly": false},
		"hostname":   "instance",
		"process": object{
			"args":            []string{"/bin/sleep", "infinity"},
			"cwd":             "/",
			"env":             []string{"PATH=/usr/local/bin:/usr/bin:/bin"},
			"user":            object{"uid": 0, "gid": 0},
			"noNewPrivileges": true,
			"capabilities":    object{},
		},
		"mounts": []object{
			{"destination": "/proc", "type": "proc", "source": "proc", "options": []string{"nosuid", "nodev", "noexec"}},
			{"destination": "/dev", "type": "tmpfs", "source": "tmpfs", "options": []string{"nosuid", "mode=755", "size=16m"}},
			{"destination": "/dev/pts", "type": "devpts", "source": "devpts", "options": []string{"nosuid", "noexec", "newinstance", "ptmxmode=0666", "mode=0620", "gid=5"}},
			{"destination": "/dev/shm", "type": "tmpfs", "source": "tmpfs", "options": []string{"nosuid", "nodev", "mode=1777", "size=64m"}},
			{"destination": "/sys", "type": "sysfs", "source": "sysfs", "options": []string{"nosuid", "nodev", "noexec", "ro"}},
		},
		"linux": object{
			"namespaces": []object{{"type": "pid"}, {"type": "mount"}, {"type": "ipc"}, {"type": "uts"}, {"type": "network", "path": netns}},
			// runsc removes ancestors it created. A shared parent can still contain another guest.
			"cgroupsPath": "/harness-cloudhost-" + id,
			"resources": object{
				"cpu":    object{"quota": int64(cpu) * period, "period": period},
				"memory": object{"limit": int64(ramGiB) << 30},
			},
		},
	})
}

// Start launches a detached instance using an already mounted disk and isolated network.
func Start(ctx context.Context, id, dir, netns string, cpu, ramGiB uint32) error {
	data, err := bundle(id, netns, cpu, ramGiB)
	if err != nil {
		return err
	}
	if !filepath.IsAbs(dir) {
		return errors.New("sandbox bundle must be an absolute path")
	}
	root, err := os.Lstat(filepath.Join(dir, "rootfs"))
	if err != nil {
		return err
	}
	if !root.IsDir() {
		return errors.New("invalid sandbox rootfs")
	}
	if err = os.MkdirAll(stateRoot, 0700); err != nil {
		return err
	}
	if err = os.WriteFile(filepath.Join(dir, "config.json"), data, 0600); err != nil {
		return err
	}
	cmd := command(ctx, "run", "--detach", id)
	cmd.Dir = dir
	if err = cmd.Run(); err != nil {
		return fmt.Errorf("start sandbox: %w", err)
	}
	return nil
}

type state struct {
	ID     string `json:"id"`
	Status string `json:"status"`
}

func runningSet(data []byte) (map[string]bool, error) {
	var rows []state
	if err := json.Unmarshal(data, &rows); err != nil {
		return nil, err
	}
	live := make(map[string]bool, len(rows))
	for _, row := range rows {
		live[row.ID] = row.Status == "running"
	}
	return live, nil
}

// Running reports the exact container state. A failed runtime query is not a stopped instance.
func Running(ctx context.Context, id string) (bool, error) {
	if !validID.MatchString(id) {
		return false, errors.New("invalid sandbox id")
	}
	live, err := RunningSet(ctx)
	return live[id], err
}

// RunningSet reads all instances with one runtime invocation per supervision pass.
func RunningSet(ctx context.Context) (map[string]bool, error) {
	if err := os.MkdirAll(stateRoot, 0700); err != nil {
		return nil, err
	}
	cmd := command(ctx, "list", "--format=json")
	cmd.WaitDelay = 2 * time.Second
	data, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("query sandbox state: %w", err)
	}
	return runningSet(data)
}

// Stop removes even a stopped sandbox. Its rootfs and network remain caller-owned.
func Stop(ctx context.Context, id string) error {
	if !validID.MatchString(id) {
		return errors.New("invalid sandbox id")
	}
	cmd := command(ctx, "delete", "--force", id)
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("delete sandbox: %w", err)
	}
	return nil
}

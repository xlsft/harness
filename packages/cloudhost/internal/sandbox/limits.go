package sandbox

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// ErrMemoryInUse means that reducing the limit could trigger a guest OOM.
var ErrMemoryInUse = errors.New("requested RAM is below current memory usage")

type controller string

func (c controller) read(key string) (string, error) {
	b, err := os.ReadFile(filepath.Join(string(c), key))
	return strings.TrimSpace(string(b)), err
}

func (c controller) write(key, value string) error {
	f, err := os.OpenFile(filepath.Join(string(c), key), os.O_WRONLY|os.O_TRUNC, 0)
	if err != nil {
		return err
	}
	_, err = f.WriteString(value)
	return errors.Join(err, f.Close())
}

func (c controller) verify(key, value string) error {
	got, err := c.read(key)
	if err != nil {
		return err
	}
	if got != value {
		return fmt.Errorf("cgroup %s: wanted %q, got %q", key, value, got)
	}
	return nil
}

func (c controller) waitFrozen(ctx context.Context) error {
	timeout, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		events, err := c.read("cgroup.events")
		if err != nil {
			return err
		}
		for line := range strings.SplitSeq(events, "\n") {
			if line == "frozen 1" {
				return nil
			}
		}
		select {
		case <-timeout.Done():
			return timeout.Err()
		case <-ticker.C:
		}
	}
}

// Resize applies verified live limits before committing the requested disk
// and manifest changes. The caller must own the instance lifecycle lock.
func Resize(ctx context.Context, id string, cpu, ramGiB uint32, commit func() error) error {
	if !validID.MatchString(id) || cpu == 0 || ramGiB == 0 {
		return errors.New("invalid sandbox limits")
	}
	return controller("/sys/fs/cgroup/harness-cloudhost-"+id).resize(ctx, cpu, ramGiB, commit)
}

func (c controller) resize(ctx context.Context, cpu, ramGiB uint32, commit func() error) (err error) {
	quota := fmt.Sprintf("%d %d", int64(cpu)*period, period)
	limit := int64(ramGiB) << 30
	memory := strconv.FormatInt(limit, 10)
	oldCPU, err := c.read("cpu.max")
	if err != nil {
		return err
	}
	oldRAM, err := c.read("memory.max")
	if err != nil {
		return err
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	if oldCPU != quota {
		if err = c.write("cpu.max", quota); err != nil {
			return err
		}
		defer func() {
			if err != nil {
				err = errors.Join(err, c.write("cpu.max", oldCPU), c.verify("cpu.max", oldCPU))
			}
		}()
		if err = c.verify("cpu.max", quota); err != nil {
			return err
		}
	}
	if oldRAM != memory {
		defer func() {
			if err != nil {
				if restore := c.setMemory(context.WithoutCancel(ctx), oldRAM); restore != nil {
					err = fmt.Errorf("RAM rollback failed (%v): %w", err, restore)
				}
			}
		}()
		if err = c.setMemory(ctx, memory); err != nil {
			return err
		}
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	return commit()
}

// Thaw on EOF, even if cloudhost dies before its deferred cleanup can run.
// The helper inherits only the freeze file descriptor and the read end of
// the pipe. It cannot target a later instance that happens to reuse the ID.
func (c controller) guardThaw() (func() error, error) {
	file, err := os.OpenFile(filepath.Join(string(c), "cgroup.freeze"), os.O_WRONLY, 0)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	cmd := exec.Command("/bin/sh", "-c", "read -r _ || printf 0 >&3")
	cmd.Env = []string{}
	cmd.ExtraFiles = []*os.File{file}
	pipe, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	if err = cmd.Start(); err != nil {
		pipe.Close()
		return nil, err
	}
	return func() error {
		pipe.Close()
		if err := cmd.Wait(); err != nil {
			if fallback := c.write("cgroup.freeze", "0"); fallback != nil {
				return errors.Join(err, fallback)
			}
		}
		return c.verify("cgroup.freeze", "0")
	}, nil
}

func (c controller) setMemory(ctx context.Context, value string) (err error) {
	current, err := c.read("memory.max")
	if err != nil || current == value {
		return err
	}
	if value != "max" {
		var limit uint64
		limit, err = strconv.ParseUint(value, 10, 64)
		if err != nil {
			return err
		}
		var old uint64
		old, err = strconv.ParseUint(current, 10, 64)
		if err != nil && current != "max" {
			return err
		}
		if current == "max" || limit < old {
			if err = c.verify("cgroup.freeze", "0"); err != nil {
				return err
			}
			thaw, e := c.guardThaw()
			if e != nil {
				return e
			}
			defer func() { err = errors.Join(err, thaw()) }()
			if err = c.write("cgroup.freeze", "1"); err != nil {
				return err
			}
			if err = c.waitFrozen(ctx); err != nil {
				return err
			}
			used, err := c.read("memory.current")
			if err != nil {
				return err
			}
			n, err := strconv.ParseUint(used, 10, 64)
			if err != nil {
				return err
			}
			if n > limit {
				return ErrMemoryInUse
			}
		}
	}
	if err = c.write("memory.max", value); err != nil {
		return err
	}
	return c.verify("memory.max", value)
}

// Usage reads cumulative CPU microseconds and charged RAM bytes independently.
// Missing controllers or malformed counters are omitted, never reported as zero.
func Usage(id string) (cpu, ram *uint64) {
	if !validID.MatchString(id) {
		return nil, nil
	}
	return controller("/sys/fs/cgroup/harness-cloudhost-" + id).usage()
}

func (c controller) usage() (cpu, ram *uint64) {
	if raw, err := c.read("memory.current"); err == nil {
		if n, err := strconv.ParseUint(raw, 10, 64); err == nil {
			ram = &n
		}
	}
	if raw, err := c.read("cpu.stat"); err == nil {
		for line := range strings.SplitSeq(raw, "\n") {
			fields := strings.Fields(line)
			if len(fields) == 2 && fields[0] == "usage_usec" {
				if n, err := strconv.ParseUint(fields[1], 10, 64); err == nil {
					cpu = &n
				}
				break
			}
		}
	}
	return cpu, ram
}

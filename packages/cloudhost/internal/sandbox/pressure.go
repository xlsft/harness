package sandbox

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// ProtectMemory leaves one sixteenth of the hard limit for reclaim and intervention.
func ProtectMemory(id string) error {
	if !validID.MatchString(id) {
		return errors.New("invalid sandbox id")
	}
	return controller("/sys/fs/cgroup/harness-cloudhost-" + id).protectMemory()
}

func (c controller) protectMemory() error {
	limit, err := c.memoryLimit()
	if err != nil {
		return err
	}
	value := strconv.FormatUint(limit-limit/16, 10)
	if err := c.write("memory.high", value); err != nil {
		return err
	}
	return c.verify("memory.high", value)
}

func (c controller) memoryLimit() (uint64, error) {
	raw, err := c.read("memory.max")
	if err != nil {
		return 0, err
	}
	n, err := strconv.ParseUint(raw, 10, 63)
	if err != nil || n == 0 {
		return 0, errors.New("expected a finite memory.max")
	}
	return n, nil
}

// gVisor backs guest memory with memfd. Count shmem, but not the disk page
// cache, which can fill memory.current during ordinary sequential writes.
func (c controller) critical() (bool, error) {
	raw, err := c.read("memory.current")
	if err != nil {
		return false, err
	}
	used, err := strconv.ParseUint(raw, 10, 63)
	if err != nil {
		return false, err
	}
	limit, err := c.memoryLimit()
	if err != nil {
		return false, err
	}
	threshold := limit - limit/10
	if used < threshold {
		return false, nil
	}
	stats, err := c.read("memory.stat")
	if err != nil {
		return false, err
	}
	var anon, shmem uint64
	for line := range strings.SplitSeq(stats, "\n") {
		k, v, _ := strings.Cut(line, " ")
		if k != "anon" && k != "shmem" {
			continue
		}
		n, err := strconv.ParseUint(v, 10, 63)
		if err != nil {
			return false, err
		}
		if k == "anon" {
			anon = n
		} else {
			shmem = n
		}
	}
	return anon+shmem >= threshold, nil
}

// Both selection and signalling stay in the guest PID namespace. Never
// interpret a guest-supplied PID as a host PID or signal the guest init.
const shedMemory = `
best=0
victim=0
for file in /proc/[0-9]*/statm; do
 pid=${file#/proc/}
 pid=${pid%/statm}
 case "$pid" in 0|1|$$|*[!0-9]*) continue ;; esac
 read -r size rss rest < "$file" || continue
 if [ "$rss" -gt "$best" ]; then best=$rss; victim=$pid; fi
done
[ "$victim" -gt 1 ] || exit 1
printf '%s' "$victim"
`

// RelievePressure terminates at most one guest process under critical pressure.
func RelievePressure(ctx context.Context, id string) (int, error) {
	if !validID.MatchString(id) {
		return 0, errors.New("invalid sandbox id")
	}
	c := controller("/sys/fs/cgroup/harness-cloudhost-" + id)
	critical, err := c.critical()
	if err != nil || !critical {
		return 0, err
	}
	parent := ctx
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	cmd := command(ctx, "exec", "--cwd=/", id, "/bin/sh", "-c", shedMemory)
	cmd.WaitDelay = time.Second
	data, err := cmd.Output()
	if err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) && parent.Err() == nil {
			// Throttling can stall the entire sentry, including the process
			// reading statm. Let it make progress before queuing another exec.
			return 0, errors.Join(fmt.Errorf("guest memory relief: %w", err), c.unstall(parent))
		}
		return 0, fmt.Errorf("guest memory relief: %w", err)
	}
	pid, err := guestPID(data)
	if err != nil {
		return 0, err
	}
	// The allocator may have exited while the guest process list was scanned.
	if critical, err := c.critical(); err != nil || !critical {
		return 0, err
	}
	// The guest shell has no CAP_KILL across UIDs. Use the runtime's
	// namespace-relative signal operation without granting guest capabilities.
	if err := command(ctx, "kill", "--pid="+strconv.Itoa(pid), id, "KILL").Run(); err != nil {
		return 0, fmt.Errorf("signal guest process: %w", err)
	}
	return pid, nil
}

func guestPID(data []byte) (int, error) {
	pid, err := strconv.ParseUint(string(data), 10, 31)
	if err != nil || pid <= 1 {
		return 0, errors.New("invalid guest PID")
	}
	return int(pid), nil
}

// Temporarily remove only the soft throttle. The hard limit stays in place.
// Recompute memory.high from the current limit in case of a concurrent resize.
func (c controller) unstall(ctx context.Context) (err error) {
	critical, err := c.critical()
	if err != nil || !critical {
		return err
	}
	if err := c.write("memory.high", "max"); err != nil {
		return err
	}
	defer func() { err = errors.Join(err, c.protectMemory()) }()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(2 * time.Second):
		return nil
	}
}

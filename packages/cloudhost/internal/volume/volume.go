// Package volume manages per-instance sparse ext4 disks on Linux.
package volume

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/unix"
)

type disk struct {
	image, root string
	run         func(context.Context, string, ...string) (string, error)
}

func command(ctx context.Context, name string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	out, err := cmd.Output()
	if err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			return "", fmt.Errorf("%s: %w: %s", name, err, strings.TrimSpace(string(exit.Stderr)))
		}
		return "", err
	}
	return strings.TrimSpace(string(out)), nil
}

// Ensure mounts dir/disk.img at dir/rootfs, creating it if absent and growing
// it online when necessary. dir must be a private, host-owned instance directory.
func Ensure(ctx context.Context, dir string, gib uint32) error {
	if gib == 0 {
		return errors.New("disk capacity must be positive")
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	return locked(ctx, dir, func(d disk, device string) error {
		return d.ensure(ctx, device, int64(gib)<<30)
	})
}

// WithLoop holds the volume lock while applying settings to the verified loop device.
func WithLoop(ctx context.Context, dir string, apply func(uint32) error) error {
	return locked(ctx, dir, func(_ disk, device string) error {
		minor, err := loopMinor(device)
		if err != nil {
			return err
		}
		return apply(minor)
	})
}

func loopMinor(device string) (uint32, error) {
	if !strings.HasPrefix(device, "/dev/loop") {
		return 0, errors.New("expected mounted instance loop device")
	}
	var st syscall.Stat_t
	if err := syscall.Lstat(device, &st); err != nil {
		return 0, err
	}
	if st.Mode&syscall.S_IFMT != syscall.S_IFBLK || unix.Major(uint64(st.Rdev)) != 7 {
		return 0, errors.New("expected loop block device")
	}
	return unix.Minor(uint64(st.Rdev)), nil
}

// Trim reclaims free ext4 blocks only on the verified image mount. A stopped
// guest has no mount and must never fall through to trimming the host.
func Trim(ctx context.Context, dir string) error {
	return locked(ctx, dir, func(d disk, device string) error {
		return d.trim(ctx, device)
	})
}

func (d disk) trim(ctx context.Context, device string) error {
	if device == "" {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	_, err := d.run(ctx, "fstrim", "--", d.root)
	return err
}

// Unmount releases the mount and its auto-clearing loop device without deleting data.
func Unmount(ctx context.Context, dir string) error {
	if _, err := os.Stat(dir); errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return locked(ctx, dir, func(d disk, device string) error {
		if device == "" {
			return nil
		}
		if err := d.trim(ctx, device); err != nil {
			log.Printf("WARNING: trim before unmount %s: %v", d.root, err)
		}
		_, err := d.run(ctx, "umount", d.root)
		return err
	})
}

func locked(ctx context.Context, dir string, action func(disk, string) error) error {
	path, err := filepath.Abs(dir)
	if err != nil {
		return err
	}
	path, err = filepath.EvalSymlinks(path)
	if err != nil {
		return err
	}
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	d := disk{filepath.Join(path, "disk.img"), filepath.Join(path, "rootfs"), command}
	for _, name := range []string{d.root, d.image} {
		info, err := os.Lstat(name)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return err
		}
		if (name == d.root && !info.IsDir()) || (name == d.image && !info.Mode().IsRegular()) {
			return fmt.Errorf("invalid volume path %s", name)
		}
	}
	table, err := os.ReadFile("/proc/self/mountinfo")
	if err != nil {
		return err
	}
	device, err := d.mounted(ctx, string(table))
	if err != nil {
		return err
	}
	return action(d, device)
}

var decodePath = strings.NewReplacer(`\040`, " ", `\011`, "\t", `\012`, "\n", `\134`, "\\")

func (d disk) mounted(ctx context.Context, table string) (string, error) {
	var device string
	for line := range strings.SplitSeq(table, "\n") {
		header, fs, ok := strings.Cut(line, " - ")
		fields := strings.Fields(header)
		if len(fields) < 5 || decodePath.Replace(fields[4]) != d.root {
			continue
		}
		source := strings.Fields(fs)
		if !ok || device != "" || fields[3] != "/" || len(source) < 2 || source[0] != "ext4" || !strings.HasPrefix(source[1], "/dev/loop") {
			return "", errors.New("unexpected mount at instance root")
		}
		device = source[1]
	}
	if device != "" {
		attached, err := d.run(ctx, "losetup", "--list", "--noheadings", "--output", "NAME", "--associated", d.image)
		if err != nil {
			return "", err
		}
		if attached != device {
			return "", errors.New("instance loop device does not match its disk")
		}
	}
	return device, nil
}

func (d disk) ensure(ctx context.Context, device string, size int64) error {
	info, err := os.Stat(d.image)
	fresh := errors.Is(err, os.ErrNotExist) && device == ""
	switch {
	case fresh:
		if err := d.format(ctx, size); err != nil {
			return err
		}
	case err != nil:
		return err
	case info.Size() > size:
		return errors.New("cannot shrink instance disk")
	case info.Size() < size:
		if err := os.Truncate(d.image, size); err != nil {
			return err
		}
	}
	if device == "" {
		if err := os.MkdirAll(d.root, 0700); err != nil {
			return err
		}
		// mount -o loop requests autoclear, including on normal unmount.
		if _, err := d.run(ctx, "mount", "-t", "ext4", "-o", "loop,nodev,nosuid,noatime", d.image, d.root); err != nil {
			return err
		}
		if fresh {
			return nil
		}
		table, err := os.ReadFile("/proc/self/mountinfo")
		if err != nil {
			return err
		}
		device, err = d.mounted(ctx, string(table))
		if err != nil {
			return err
		}
		if device == "" {
			return errors.New("missing instance mount")
		}
	}
	// A crash after truncate may leave either the loop device or ext4 smaller
	// than the image. Reconcile both even when the file already has this size.
	if _, err := d.run(ctx, "losetup", "--set-capacity", device); err != nil {
		return err
	}
	_, err = d.run(ctx, "resize2fs", device)
	return err
}

func (d disk) format(ctx context.Context, size int64) error {
	// Publish only a fully formatted image. A retry can discard an interrupted
	// format without ever running mkfs on a published disk.
	tmp := d.image + ".new"
	if err := os.Remove(tmp); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
	if err != nil {
		return err
	}
	defer f.Close()
	defer os.Remove(tmp)
	if err := f.Truncate(size); err != nil {
		return err
	}
	if _, err := d.run(ctx, "mkfs.ext4", "-q", "-F", "-b", "4096", "-m", "0", tmp); err != nil {
		return err
	}
	if err := f.Sync(); err != nil {
		return err
	}
	return os.Rename(tmp, d.image)
}

package volume

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"syscall"
	"testing"
)

func TestInterruptedFormatAndGrowth(t *testing.T) {
	ctx := t.Context()
	path := t.TempDir()
	var calls []string
	fail := "mkfs.ext4"
	d := disk{filepath.Join(path, "disk.img"), filepath.Join(path, "rootfs"), func(ctx context.Context, name string, args ...string) (string, error) {
		calls = append(calls, name)
		if name == fail {
			return "", errors.New("interrupted")
		}
		return "", nil
	}}
	if err := d.ensure(ctx, "", 1<<20); err == nil {
		t.Fatal("formatted incomplete disk")
	}
	if _, err := os.Stat(d.image); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("incomplete disk published")
	}
	fail = ""
	if err := d.ensure(ctx, "", 1<<20); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(calls, []string{"mkfs.ext4", "mkfs.ext4", "mount"}) {
		t.Fatal(calls)
	}
	file, err := os.OpenFile(d.image, os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	if _, err := file.WriteString("persistent"); err != nil {
		t.Fatal(err)
	}
	calls = nil
	fail = "resize2fs"
	if err := d.ensure(ctx, "/dev/loop7", 2<<20); err == nil {
		t.Fatal("ignored resize error")
	}
	fail = ""
	if err := d.ensure(ctx, "/dev/loop7", 2<<20); err != nil {
		t.Fatal(err)
	}
	if err := d.ensure(ctx, "/dev/loop7", 1<<20); err == nil {
		t.Fatal("allowed shrinking")
	}
	if !reflect.DeepEqual(calls, []string{"losetup", "resize2fs", "losetup", "resize2fs"}) {
		t.Fatal(calls)
	}
	info, err := file.Stat()
	if err != nil || info.Size() != 2<<20 {
		t.Fatalf("wrong size: %v %v", info, err)
	}
	data := make([]byte, len("persistent"))
	if _, err := file.ReadAt(data, 0); err != nil || string(data) != "persistent" {
		t.Fatalf("data lost: %q %v", data, err)
	}
}

func TestRefuseUnrelatedMounts(t *testing.T) {
	ctx := t.Context()
	d := disk{"/a b/disk.img", "/a b/rootfs", func(context.Context, string, ...string) (string, error) { return "/dev/loop7", nil }}
	table := `23 22 7:7 / /a\040b/rootfs rw shared:13 - ext4 /dev/loop7 rw`
	if device, err := d.mounted(ctx, table); err != nil || device != "/dev/loop7" {
		t.Fatalf("%s %v", device, err)
	}
	for _, bad := range []string{table + "\n" + table, strings.ReplaceAll(table, "loop7", "loop8"), strings.ReplaceAll(table, "ext4", "xfs"), strings.ReplaceAll(table, " / ", " /sub ")} {
		if _, err := d.mounted(ctx, bad); err == nil {
			t.Fatal(bad)
		}
	}
}

func TestRefuseSymlinksAndEmptyDisks(t *testing.T) {
	dir := t.TempDir()
	if err := Ensure(t.Context(), dir, 0); err == nil {
		t.Fatal("zero capacity")
	}
	if err := os.Symlink(dir, filepath.Join(dir, "rootfs")); err != nil {
		t.Fatal(err)
	}
	if err := Ensure(t.Context(), dir, 1); err == nil || !strings.Contains(err.Error(), "invalid volume path") {
		t.Fatalf("accepted symlink: %v", err)
	}
}

func TestTrimOnlyMountedVolume(t *testing.T) {
	calls := 0
	d := disk{root: "/private/instance/rootfs"}
	d.run = func(_ context.Context, name string, args ...string) (string, error) {
		calls++
		if name != "fstrim" || !reflect.DeepEqual(args, []string{"--", d.root}) {
			t.Fatalf("unexpected trim: %s %v", name, args)
		}
		return "", syscall.EIO
	}
	if err := d.trim(t.Context(), ""); err != nil || calls != 0 {
		t.Fatal("attempted to trim the host")
	}
	if err := d.trim(t.Context(), "/dev/loop7"); !errors.Is(err, syscall.EIO) || calls != 1 {
		t.Fatal("lost trim error")
	}
	if err := WithLoop(t.Context(), t.TempDir(), func(uint32) error {
		t.Fatal("accepted an unmounted root")
		return nil
	}); err == nil {
		t.Fatal("missing loop device")
	}
}

func TestLinuxVolume(t *testing.T) {
	if os.Getenv("HARNESS_TEST_LOOP") != "1" {
		t.Skip("requires a privileged Linux host with loop support")
	}
	ctx := t.Context()
	dir := t.TempDir()
	defer func() {
		if err := Unmount(context.Background(), dir); err != nil {
			t.Error(err)
		}
	}()
	if err := Ensure(ctx, dir, 1); err != nil {
		t.Fatal(err)
	}
	if err := WithLoop(ctx, dir, func(uint32) error { return nil }); err != nil {
		t.Fatal(err)
	}
	blocks := func() int64 {
		t.Helper()
		var st syscall.Stat_t
		if err := syscall.Stat(filepath.Join(dir, "disk.img"), &st); err != nil {
			t.Fatal(err)
		}
		return st.Blocks
	}
	tmp := filepath.Join(dir, "rootfs", "discard")
	f, err := os.Create(tmp)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.Write(make([]byte, 32<<20)); err != nil {
		t.Fatal(err)
	}
	if err := f.Sync(); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	before := blocks()
	if err := os.Remove(tmp); err != nil {
		t.Fatal(err)
	}
	if err := Trim(ctx, dir); err != nil {
		t.Fatal(err)
	}
	if after := blocks(); after >= before {
		t.Fatalf("trim did not free blocks: %d -> %d", before, after)
	}
	name := filepath.Join(dir, "rootfs", "test")
	if err := os.WriteFile(name, []byte("persistent"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := Ensure(ctx, dir, 2); err != nil {
		t.Fatal(err)
	}
	var fs syscall.Statfs_t
	if err := syscall.Statfs(name, &fs); err != nil || uint64(fs.Blocks)*uint64(fs.Bsize) <= 1<<30 {
		t.Fatalf("filesystem did not grow: %+v %v", fs, err)
	}
	if err := Ensure(ctx, dir, 1); err == nil {
		t.Fatal("allowed shrink")
	}
	if err := Unmount(ctx, dir); err != nil {
		t.Fatal(err)
	}
	if err := Unmount(ctx, dir); err != nil {
		t.Fatal(err)
	}
	if err := Ensure(ctx, dir, 2); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(name); err != nil || string(data) != "persistent" {
		t.Fatalf("data lost: %q %v", data, err)
	}
}

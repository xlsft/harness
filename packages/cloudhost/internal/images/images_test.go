package images

import (
	"context"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"testing"
)

func TestCatalog(t *testing.T) {
	want := []string{"ubuntu-26.04", "ubuntu-24.04", "debian-12", "debian-13"}
	if !slices.Equal(IDs(), want) {
		t.Fatal(IDs())
	}
	for _, image := range catalog {
		repo, _, _ := strings.Cut(image.id, "-")
		if !regexp.MustCompile("^docker://docker[.]io/library/" + repo + "@sha256:[0-9a-f]{64}$").MatchString(image.source) {
			t.Fatal(image.source)
		}
	}
}

func commands(t *testing.T, copyScript, unpackScript string) {
	t.Helper()
	bin := t.TempDir()
	for name, script := range map[string]string{"skopeo": copyScript, "umoci": unpackScript} {
		if err := os.WriteFile(filepath.Join(bin, name), []byte("#!/bin/sh\nset -eu\n"+script+"\n"), 0700); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", bin+":/usr/bin:/bin")
}

func TestInstall(t *testing.T) {
	// Reproduce the systemd unit's process-wide umask. Do not run in parallel.
	defer syscall.Umask(syscall.Umask(0027))
	root := t.TempDir()
	if err := os.Mkdir(filepath.Join(root, "lost+found"), 0700); err != nil {
		t.Fatal(err)
	}
	sentinel := filepath.Join(t.TempDir(), "outside")
	t.Setenv("OUTSIDE", sentinel)
	t.Setenv("SOURCE", catalog[2].source)
	commands(t, `test "$1 $2 $3 $4 $5 $6" = "--override-os linux --override-arch amd64 copy $SOURCE"
test "$7" = "oci:${7#oci:}"`, `test "$1 $2" = "unpack --image"
mkdir -p "$4/rootfs/etc" "$4/rootfs/usr/bin"
ln -s "$OUTSIDE" "$4/rootfs/etc/resolv.conf"
ln -s usr/bin "$4/rootfs/bin"`)
	if err := Install(t.Context(), "debian-12", root); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(sentinel); !os.IsNotExist(err) {
		t.Fatal("escaped root")
	}
	info, err := os.Stat(filepath.Join(root, "etc/resolv.conf"))
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0644 {
		t.Fatalf("unprivileged guests need resolver access, got %o", info.Mode().Perm())
	}
	if data, err := os.ReadFile(filepath.Join(root, "etc/resolv.conf")); err != nil || !strings.Contains(string(data), "nameserver 1.1.1.1") {
		t.Fatal(err, string(data))
	}
	if link, err := os.Readlink(filepath.Join(root, "bin")); err != nil || link != "usr/bin" {
		t.Fatal(err, link)
	}
	if err := Install(t.Context(), "debian-12", root); err == nil {
		t.Fatal("overwrote live volume")
	}
}

func TestFailures(t *testing.T) {
	for _, step := range []string{"unknown", "copy", "unpack", "cancel", "symlink", "missing-resolver-dir", "missing-volume", "malformed-bundle", "collision"} {
		t.Run(step, func(t *testing.T) {
			root := t.TempDir()
			t.Setenv("OUTSIDE", t.TempDir())
			id := "debian-13"
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			copyScript, unpackScript := "true", "true"
			switch step {
			case "unknown":
				id = "docker://other"
			case "copy":
				copyScript = "exit 1"
			case "unpack":
				unpackScript = "exit 1"
			case "cancel":
				cancel()
			case "symlink":
				unpackScript = `mkdir -p "$4/rootfs"; ln -s "$OUTSIDE" "$4/rootfs/etc"`
			case "missing-resolver-dir":
				unpackScript = `mkdir -p "$4/rootfs"`
			case "missing-volume":
				if err := Install(ctx, id, filepath.Join(root, "missing")); err == nil {
					t.Fatal("installed without volume")
				}
				return
			case "malformed-bundle":
				unpackScript = "true"
			case "collision":
				unpackScript = `mkdir -p "$4/rootfs/etc" "$4/rootfs/lost+found"`
				if err := os.Mkdir(filepath.Join(root, "lost+found"), 0700); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(filepath.Join(root, "lost+found", "data"), []byte("present"), 0600); err != nil {
					t.Fatal(err)
				}
			}
			commands(t, copyScript, unpackScript)
			if err := Install(ctx, id, root); err == nil {
				t.Fatal("expected error")
			}
			if step == "collision" {
				if _, err := os.Stat(filepath.Join(root, "lost+found", "data")); err != nil {
					t.Fatal(err)
				}
				return
			}
			if files, err := os.ReadDir(root); err != nil || len(files) != 0 {
				t.Fatal(err, files)
			}
		})
	}
}

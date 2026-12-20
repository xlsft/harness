// Package images installs pinned official Linux/amd64 root filesystems.
package images

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
)

// Docker Hub library manifest digests for linux/amd64, not mutable tags
// or multi-platform indexes. Refresh each digest from its corresponding tag.
var catalog = [...]struct{ id, source string }{
	{"ubuntu-26.04", "docker://docker.io/library/ubuntu@sha256:59ece4bf6b7ecc5850550e13c2703fd252715fa4b0108bddb402651f68274c4c"},
	{"ubuntu-24.04", "docker://docker.io/library/ubuntu@sha256:2cdbdced2e493da98397988c0b9d4da21e8d4e4294a9bda51ee17d2df95e246a"},
	{"debian-12", "docker://docker.io/library/debian@sha256:33fc44453a598baa52b37ff6508fda79efcf6a2accca7c211eb59251ced5c300"},
	{"debian-13", "docker://docker.io/library/debian@sha256:44d3090379a2b9c3035efbb6c4176fcd8f10c4ee8cb929b545126f6dc320b02f"},
}

// IDs returns the available images in display order.
func IDs() []string {
	ids := make([]string, len(catalog))
	for i, image := range catalog {
		ids[i] = image.id
	}
	return ids
}

// Install unpacks id on a newly mounted, empty instance volume. The caller
// must keep the volume offline and discard incomplete installations.
func Install(ctx context.Context, id, rootfs string) error {
	for _, image := range catalog {
		if image.id == id {
			return install(ctx, image.source, rootfs)
		}
	}
	return errors.New("unknown cloud image")
}

func install(ctx context.Context, source, rootfs string) error {
	entries, err := os.ReadDir(rootfs)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if entry.Name() != "lost+found" || !entry.IsDir() {
			return errors.New("refusing to overwrite a populated volume")
		}
	}
	// Keep both the image and unpacked files inside the disk quota. Renames
	// then preserve owners, capabilities, hard links and extended attributes.
	stage, err := os.MkdirTemp(rootfs, ".install-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	ref := filepath.Join(stage, "oci") + ":base"
	bundle := filepath.Join(stage, "bundle")
	if err := run(ctx, "skopeo", "--override-os", "linux", "--override-arch", "amd64", "copy", source, "oci:"+ref); err != nil {
		return err
	}
	if err := run(ctx, "umoci", "unpack", "--image", ref, bundle); err != nil {
		return err
	}

	dir := filepath.Join(bundle, "rootfs")
	root, err := os.OpenRoot(dir)
	if err != nil {
		return err
	}
	defer root.Close()
	// Do not follow an image's resolv.conf symlink or copy the host resolver.
	const resolver = "etc/resolv.conf"
	if err := root.Remove(resolver); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if err := root.WriteFile(resolver, []byte("nameserver 1.1.1.1\nnameserver 9.9.9.9\n"), 0644); err != nil {
		return err
	}
	// Override the host service umask so unprivileged guest processes can resolve DNS.
	if err := root.Chmod(resolver, 0644); err != nil {
		return err
	}
	entries, err = os.ReadDir(dir)
	if err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	for _, entry := range entries {
		if err := os.Rename(filepath.Join(dir, entry.Name()), filepath.Join(rootfs, entry.Name())); err != nil {
			return err
		}
	}
	return os.Chmod(rootfs, 0755)
}

func run(ctx context.Context, name string, args ...string) error {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Stderr = os.Stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	return nil
}

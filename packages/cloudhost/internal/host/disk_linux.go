package host

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"syscall"

	"github.com/xlsft/harness/packages/cloudhost/internal/images"
	"github.com/xlsft/harness/packages/cloudhost/internal/sandbox"
)

// The wire digest covers the version, logical length, manifest digest, all
// extent coordinates and bytes, and the terminal (size,0) record. No holes
// need to be read, transmitted or allocated. Peer authentication is separate.
const diskVersion = "HCDISK01"

func diskHeader(expected manifest) ([]byte, error) {
	if expected.Disk == 0 || expected.CPU == 0 || expected.RAM == 0 || !slices.Contains(images.IDs(), expected.Image) {
		return nil, errors.New("invalid transfer manifest")
	}
	data, err := json.Marshal(expected)
	if err != nil {
		return nil, err
	}
	sum := sha256.Sum256(data)
	return append(binary.BigEndian.AppendUint64([]byte(diskVersion), uint64(expected.Disk)<<30), sum[:]...), nil
}

func sendDisk(ctx context.Context, dir string, expected manifest, w io.Writer) error {
	data, err := os.ReadFile(filepath.Join(dir, "instance.json"))
	if err != nil {
		return err
	}
	var current manifest
	if err := json.Unmarshal(data, &current); err != nil || current != expected {
		return errors.New("source manifest changed")
	}
	running, err := sandbox.Running(ctx, filepath.Base(dir))
	if err != nil {
		return err
	}
	if running {
		return errors.New("cannot transfer a running instance")
	}
	image := filepath.Join(dir, "disk.img")
	out, err := exec.CommandContext(ctx, "losetup", "--associated", image).Output()
	if err != nil {
		return fmt.Errorf("check loop attachment: %w", err)
	}
	if len(bytes.TrimSpace(out)) != 0 {
		return errors.New("cannot transfer an attached disk")
	}
	f, err := os.OpenFile(image, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return err
	}
	defer f.Close()
	return writeDisk(ctx, f, expected, w)
}

func writeDisk(ctx context.Context, f *os.File, expected manifest, w io.Writer) error {
	const seekData, seekHole = 3, 4 // Linux SEEK_DATA and SEEK_HOLE
	header, err := diskHeader(expected)
	if err != nil {
		return err
	}
	size := int64(expected.Disk) << 30
	info, err := f.Stat()
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() || info.Size() != size {
		return errors.New("unexpected source disk size or type")
	}
	digest := sha256.New()
	body := io.MultiWriter(w, digest)
	if _, err := body.Write(header); err != nil {
		return err
	}
	buf := make([]byte, 256<<10)
	for offset := int64(0); offset < size; {
		if err := ctx.Err(); err != nil {
			return err
		}
		start, err := f.Seek(offset, seekData)
		if errors.Is(err, syscall.ENXIO) {
			break
		}
		if err != nil {
			return err
		}
		end, err := f.Seek(start, seekHole)
		if err != nil {
			return err
		}
		if start < offset || end <= start || end > size {
			return errors.New("invalid source disk extent")
		}
		if err := binary.Write(body, binary.BigEndian, [2]int64{start, end - start}); err != nil {
			return err
		}
		if err := copyExtent(ctx, body, io.NewSectionReader(f, start, end-start), end-start, buf); err != nil {
			return err
		}
		offset = end
	}
	if err := binary.Write(body, binary.BigEndian, [2]int64{size, 0}); err != nil {
		return err
	}
	_, err = io.Copy(w, bytes.NewReader(digest.Sum(nil)))
	return err
}

func copyExtent(ctx context.Context, dst io.Writer, src io.Reader, length int64, buf []byte) error {
	for length > 0 {
		if err := ctx.Err(); err != nil {
			return err
		}
		part := buf[:min(int64(len(buf)), length)]
		if _, err := io.ReadFull(src, part); err != nil {
			return err
		}
		n, err := dst.Write(part)
		if err != nil {
			return err
		}
		if n != len(part) {
			return io.ErrShortWrite
		}
		length -= int64(n)
	}
	return nil
}

func readDisk(ctx context.Context, f *os.File, expected manifest, r io.Reader) error {
	header, err := diskHeader(expected)
	if err != nil {
		return err
	}
	digest := sha256.New()
	body := io.TeeReader(r, digest)
	buf := make([]byte, 256<<10)
	if _, err := io.ReadFull(body, buf[:len(header)]); err != nil {
		return err
	}
	if !bytes.Equal(header, buf[:len(header)]) {
		return errors.New("unexpected disk version, size or manifest")
	}
	size := int64(expected.Disk) << 30
	if err := f.Truncate(size); err != nil {
		return err
	}
	var end int64
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		var record [2]int64
		if err := binary.Read(body, binary.BigEndian, &record); err != nil {
			return err
		}
		start, length := record[0], record[1]
		if start == size && length == 0 {
			break
		}
		if start < end || start >= size || length <= 0 || length > size-start {
			return errors.New("invalid disk extent")
		}
		if _, err := f.Seek(start, io.SeekStart); err != nil {
			return err
		}
		if err := copyExtent(ctx, f, body, length, buf); err != nil {
			return err
		}
		end = start + length
	}
	var sum [sha256.Size]byte
	if _, err := io.ReadFull(r, sum[:]); err != nil {
		return err
	}
	if !bytes.Equal(digest.Sum(nil), sum[:]) {
		return errors.New("disk checksum mismatch")
	}
	if _, err := io.ReadFull(r, buf[:1]); err != io.EOF {
		return errors.New("unexpected trailing disk stream")
	}
	return f.Sync()
}

// The caller holds the host lifecycle gate. Never replace an existing
// instance. Publish the receipt atomically with the manifest and disk.
func receiveDisk(ctx context.Context, dir string, expected manifest, operation string, r io.Reader) error {
	if operation == "" {
		return errors.New("missing transfer operation")
	}
	if _, err := os.Lstat(dir); err == nil {
		return os.ErrExist
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	parent := filepath.Dir(dir)
	tmp, err := os.MkdirTemp(parent, ".incoming-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	f, err := os.OpenFile(filepath.Join(tmp, "disk.img"), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	if err := errors.Join(readDisk(ctx, f, expected, r), f.Close()); err != nil {
		return err
	}
	data, err := json.Marshal(expected)
	if err != nil {
		return err
	}
	for name, content := range map[string][]byte{"instance.json": data, "transfer.id": []byte(operation)} {
		file, err := os.OpenFile(filepath.Join(tmp, name), os.O_CREATE|os.O_EXCL|os.O_WRONLY|os.O_SYNC, 0600)
		if err != nil {
			return err
		}
		_, writeErr := file.Write(content)
		if err := errors.Join(writeErr, file.Close()); err != nil {
			return err
		}
	}
	if err := syncDirectory(tmp); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := os.Rename(tmp, dir); err != nil {
		return err
	}
	return syncDirectory(parent)
}

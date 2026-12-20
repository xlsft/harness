package host

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"math"
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

var diskSpec = manifest{Image: "debian-12", CPU: 2, RAM: 4, Disk: 1}

type boundedStream struct{ bytes.Buffer }

func (s *boundedStream) Write(p []byte) (int, error) {
	if s.Len()+len(p) > 8<<20 {
		return 0, errors.New("sender did not skip sparse regions")
	}
	return s.Buffer.Write(p)
}

func TestDiskSparseTransfer(t *testing.T) {
	root := t.TempDir()
	f, err := os.Create(filepath.Join(root, "source"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	const size = 1 << 30
	if err := f.Truncate(size); err != nil {
		t.Fatal(err)
	}
	content := bytes.Repeat([]byte("x"), 513<<10)
	for _, pos := range []int64{0, size - int64(len(content))} {
		if _, err := f.WriteAt(content, pos); err != nil {
			t.Fatal(err)
		}
	}
	var stream boundedStream
	if err := writeDisk(t.Context(), f, diskSpec, &stream); err != nil {
		t.Fatal(err)
	}
	dest := filepath.Join(root, "destination")
	if err := receiveDisk(t.Context(), dest, diskSpec, "move1", &stream); err != nil {
		t.Fatal(err)
	}
	got, err := os.Open(filepath.Join(dest, "disk.img"))
	if err != nil {
		t.Fatal(err)
	}
	defer got.Close()
	info, err := got.Stat()
	if err != nil {
		t.Fatal(err)
	}
	if info.Size() != size || info.Sys().(*syscall.Stat_t).Blocks*512 > 8<<20 {
		t.Fatalf("lost sparse layout: %+v", info)
	}
	for _, pos := range []int64{0, size / 2, size - int64(len(content))} {
		data := make([]byte, len(content))
		if _, err := got.ReadAt(data, pos); err != nil {
			t.Fatal(err)
		}
		want := content
		if pos == size/2 {
			want = make([]byte, len(content))
		}
		if !bytes.Equal(want, data) {
			t.Fatalf("bad data at %d", pos)
		}
	}
	receipt, err := os.ReadFile(filepath.Join(dest, "transfer.id"))
	if err != nil || string(receipt) != "move1" {
		t.Fatalf("receipt: %q %v", receipt, err)
	}
	metadata, err := os.ReadFile(filepath.Join(dest, "instance.json"))
	var spec manifest
	if err != nil || json.Unmarshal(metadata, &spec) != nil || spec != diskSpec {
		t.Fatalf("metadata: %q %v", metadata, err)
	}
	if err := receiveDisk(t.Context(), dest, diskSpec, "move2", &stream); !errors.Is(err, os.ErrExist) {
		t.Fatal(err)
	}
}

func TestDiskRejectsMalformedStreams(t *testing.T) {
	header, err := diskHeader(diskSpec)
	if err != nil {
		t.Fatal(err)
	}
	const size = 1 << 30
	record := func(offset, length int64) []byte {
		return binary.BigEndian.AppendUint64(binary.BigEndian.AppendUint64(nil, uint64(offset)), uint64(length))
	}
	seal := func(chunks ...[]byte) []byte {
		raw := bytes.Join(append([][]byte{header}, chunks...), nil)
		hash := sha256.Sum256(raw)
		return append(raw, hash[:]...)
	}
	end := record(size, 0)
	valid := seal(record(0, 1), []byte{42}, end)
	mutate := func(i int) []byte {
		data := bytes.Clone(valid)
		data[i] ^= 1
		return data
	}
	for name, stream := range map[string][]byte{
		"manifest": mutate(20), "wrong size": mutate(10), "payload": mutate(len(header) + 16),
		"checksum": mutate(len(valid) - 1), "truncated": valid[:len(valid)-1], "trailing": append(bytes.Clone(valid), 0),
		"overflow": seal(record(1, math.MaxInt64), end), "negative": seal(record(-1, 0), end),
		"past end": seal(record(size, 1), []byte{1}, end), "zero": seal(record(10, 0), end),
		"short extent": seal(record(0, 1000), end), "overlap": seal(record(11, 2), []byte{1, 2}, record(12, 1), []byte{3}, end),
	} {
		t.Run(name, func(t *testing.T) {
			parent := t.TempDir()
			if err := receiveDisk(t.Context(), filepath.Join(parent, "target"), diskSpec, "move1", bytes.NewReader(stream)); err == nil {
				t.Fatal("invalid stream accepted")
			}
			entries, err := os.ReadDir(parent)
			if err != nil || len(entries) != 0 {
				t.Fatalf("left partial disk: %v %v", entries, err)
			}
		})
	}
}

func TestDiskRefusesUnexpectedSource(t *testing.T) {
	f, err := os.CreateTemp(t.TempDir(), "img")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if err := writeDisk(t.Context(), f, diskSpec, io.Discard); err == nil {
		t.Fatal("accepted wrong source size")
	}
	if _, err := diskHeader(manifest{}); err == nil {
		t.Fatal("accepted missing manifest")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := receiveDisk(ctx, filepath.Join(t.TempDir(), "target"), diskSpec, "move1", bytes.NewReader(nil)); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

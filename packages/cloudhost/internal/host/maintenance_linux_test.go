package host

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestDiskMaintenance(t *testing.T) {
	s := New(t.TempDir())
	if s.DiskLimits.IOPS != 500 || s.DiskLimits.BytesPerSecond != 100<<20 {
		t.Fatal(s.DiskLimits)
	}
	for _, id := range []string{"guest", ".staging", "guest.reinstall"} {
		if err := os.Mkdir(filepath.Join(s.Root, id), 0700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(t.TempDir(), filepath.Join(s.Root, "link")); err != nil {
		t.Fatal(err)
	}
	visits := 0
	s.eachDisk(t.Context(), func(id, dir string) {
		visits++
		if id != "guest" || dir != filepath.Join(s.Root, id) || len(s.gate) != 1 {
			t.Fatal(id, dir)
		}
	})
	if visits != 1 || len(s.gate) != 0 {
		t.Fatal(visits)
	}
	ctx, cancel := context.WithCancel(t.Context())
	s.gate <- struct{}{}
	done := make(chan struct{})
	go func() { s.TrimDisks(ctx, time.Millisecond); close(done) }()
	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("shutdown blocked on lifecycle gate")
	}
	<-s.gate
}

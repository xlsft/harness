package host

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"connectrpc.com/connect"
)

func makeDisk(t *testing.T, dir, marker string) {
	t.Helper()
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "disk.img"), []byte(marker), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "instance.json"), []byte(`{"Image":"debian-12","CPU":1,"RAM":2,"Disk":3}`), 0600); err != nil {
		t.Fatal(err)
	}
}

func expectDisk(t *testing.T, dir, marker string) {
	t.Helper()
	got, err := os.ReadFile(filepath.Join(dir, "disk.img"))
	if err != nil || string(got) != marker {
		t.Fatalf("got disk %q, expected %q: %v", got, marker, err)
	}
}

func TestReinstallJournal(t *testing.T) {
	for _, success := range []bool{false, true} {
		dir := filepath.Join(t.TempDir(), "guest")
		makeDisk(t, dir, "original")
		starts := 0
		r := replacement{dir: dir, stop: func(context.Context) error { return nil }, restart: func(context.Context) error {
			starts++
			expectDisk(t, dir, "original")
			return nil
		}}
		j, err := readJournal(dir)
		if err != nil {
			t.Fatal(err)
		}
		failure := errors.New("install failed")
		digest := [32]byte{1}
		err = r.replace(t.Context(), j, "plan1", digest, true, func() error {
			expectDisk(t, dir+".previous", "original")
			makeDisk(t, dir, "new")
			if !success {
				return failure
			}
			return nil
		})
		if success {
			if err != nil || starts != 0 {
				t.Fatal(err, starts)
			}
			expectDisk(t, dir, "new")
		} else {
			if !errors.Is(err, failure) || starts != 1 {
				t.Fatal(err, starts)
			}
			expectDisk(t, dir, "original")
		}
		if _, err = os.Stat(dir + ".previous"); !errors.Is(err, os.ErrNotExist) {
			t.Fatal(err)
		}
		saved, err := readJournal(dir)
		if err != nil {
			t.Fatal(err)
		}
		if replay, err := saved.replay("plan1", digest); !replay || (err == nil) != success {
			t.Fatal(replay, err)
		}
		if replay, err := saved.replay("plan1", [32]byte{2}); !replay || connect.CodeOf(err) != connect.CodeAborted {
			t.Fatal(replay, err)
		}
		if replay, err := saved.replay("plan2", digest); replay || err != nil {
			t.Fatal(replay, err)
		}
	}
}

func TestInterruptedReinstall(t *testing.T) {
	for _, stage := range []string{"stopping", "backup", "installing", "committed"} {
		t.Run(stage, func(t *testing.T) {
			dir := filepath.Join(t.TempDir(), "guest")
			j := journal{Pending: "x", Restart: true, Results: map[string]receipt{"x": {}}}
			if stage == "stopping" {
				makeDisk(t, dir, "old")
			} else {
				makeDisk(t, dir+".previous", "old")
			}
			if stage == "installing" || stage == "committed" {
				makeDisk(t, dir, "replacement")
			}
			if stage == "committed" {
				j.Pending = ""
				j.Results["x"] = receipt{Success: true}
			}
			if err := j.save(dir); err != nil {
				t.Fatal(err)
			}
			starts := 0
			r := replacement{dir: dir, stop: func(context.Context) error { return nil }, restart: func(context.Context) error { starts++; return nil }}
			for range 2 {
				if err := r.recover(t.Context()); err != nil {
					t.Fatal(err)
				}
			}
			if stage == "committed" {
				expectDisk(t, dir, "replacement")
				if starts != 0 {
					t.Fatal(starts)
				}
			} else {
				expectDisk(t, dir, "old")
				if starts != 1 {
					t.Fatal(starts)
				}
			}
		})
	}
}

func TestRollbackWaitsForUnmount(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "guest")
	makeDisk(t, dir+".previous", "old")
	makeDisk(t, dir, "replacement")
	j := journal{Pending: "op", Results: map[string]receipt{"op": {}}}
	if err := j.save(dir); err != nil {
		t.Fatal(err)
	}
	busy := errors.New("busy")
	r := replacement{dir: dir, stop: func(context.Context) error { return busy }}
	if err := r.recover(t.Context()); !errors.Is(err, busy) {
		t.Fatal(err)
	}
	expectDisk(t, dir+".previous", "old")
	expectDisk(t, dir, "replacement")
	r.stop = func(context.Context) error { return nil }
	if err := r.recover(t.Context()); err != nil {
		t.Fatal(err)
	}
	expectDisk(t, dir, "old")
}

func TestReinstallRetriesCleanupAfterCommit(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "guest")
	makeDisk(t, dir, "original")
	r := replacement{dir: dir, stop: func(context.Context) error { return nil }}
	j, err := readJournal(dir)
	if err != nil {
		t.Fatal(err)
	}
	blocker := filepath.Join(dir+".previous", "blocker")
	err = r.replace(t.Context(), j, "plan", [32]byte{1}, false, func() error {
		makeDisk(t, dir, "new")
		return os.WriteFile(blocker, []byte("busy"), 0600)
	})
	if connect.CodeOf(err) != connect.CodeUnavailable {
		t.Fatal(err)
	}
	if err := os.Remove(blocker); err != nil {
		t.Fatal(err)
	}
	if err := r.recover(t.Context()); err != nil {
		t.Fatal(err)
	}
	expectDisk(t, dir, "new")
	saved, err := readJournal(dir)
	if err != nil {
		t.Fatal(err)
	}
	if ok, err := saved.replay("plan", [32]byte{1}); !ok || err != nil {
		t.Fatal(ok, err)
	}
}

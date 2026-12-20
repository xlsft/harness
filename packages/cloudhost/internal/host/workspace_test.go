package host

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"connectrpc.com/connect"
)

func TestWorkspaceOfflineBootstrap(t *testing.T) {
	for _, ids := range [][]string{nil, {"podman"}} {
		policy, rules := offlinePolicy(t)
		marker := filepath.Join(policy.dir, workspacePending)
		if err := os.WriteFile(marker, nil, 0600); err != nil {
			t.Fatal(err)
		}
		var calls []string
		record := func(action string) error {
			if !slices.Equal(*rules, []bool{true}) {
				t.Fatal("unexpected offline network state", *rules)
			}
			calls = append(calls, action)
			return nil
		}
		w := guestWorkspace{
			installBase:     func() error { return record("base") },
			installPackages: func(ids []string) error { return record(ids[0]) },
			restore:         func() error { return record("restore") },
		}
		for _, fresh := range []bool{true, false} {
			if err := w.provision(t.Context(), policy, ids, fresh, true); err != nil {
				t.Fatal(err)
			}
		}
		expected := []string{"base"}
		if len(ids) > 0 {
			expected = append(expected, "podman", "restore")
		}
		if !slices.Equal(calls, expected) || !slices.Equal(*rules, []bool{true, false}) {
			t.Fatal(calls, *rules)
		}
		if _, err := os.Stat(marker); !errors.Is(err, os.ErrNotExist) {
			t.Fatal(err)
		}
	}
}

func TestWorkspaceOfflineFailure(t *testing.T) {
	p, rules := offlinePolicy(t)
	if err := os.WriteFile(filepath.Join(p.dir, workspacePending), nil, 0600); err != nil {
		t.Fatal(err)
	}
	failure := errors.New("package error")
	w := guestWorkspace{installBase: func() error { return failure }}
	if err := w.provision(t.Context(), p, nil, true, true); !errors.Is(err, failure) {
		t.Fatal(err)
	}
	if err := w.provision(t.Context(), p, nil, false, true); connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatal(err)
	}
	if !slices.Equal(*rules, []bool{true, false}) {
		t.Fatal("retry reopened network", *rules)
	}
}

func TestWorkspaceLifecycle(t *testing.T) {
	p, _ := offlinePolicy(t)
	var calls []string
	w := guestWorkspace{
		installPackages: func(ids []string) error { calls = append(calls, ids...); return nil },
		restore:         func() error { calls = append(calls, "restore"); return nil },
		snapshot:        func() error { calls = append(calls, "snapshot"); return nil },
	}
	if err := w.provision(t.Context(), p, []string{"podman"}, false, false); err != nil {
		t.Fatal(err)
	}
	stop := func() error { calls = append(calls, "stop"); return nil }
	if err := w.stop(true, stop); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(calls, []string{"podman", "restore", "snapshot", "stop"}) {
		t.Fatal(calls)
	}
	failure := errors.New("snapshot failed")
	w.snapshot = func() error { return failure }
	if err := w.stop(true, stop); !errors.Is(err, failure) || len(calls) != 4 {
		t.Fatal(err, calls)
	}
	if err := w.stop(false, stop); err != nil || len(calls) != 5 {
		t.Fatal(err, calls)
	}
}

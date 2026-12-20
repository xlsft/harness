package host

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"google.golang.org/protobuf/proto"
)

func TestInternetPresence(t *testing.T) {
	req := &pb.EnsureRequest{ImageId: "debian-12", Vcpu: 1, RamGib: 2, DiskGib: 3}
	online := targetManifest(req, manifest{})
	data, err := json.Marshal(online)
	if err != nil || string(data) != `{"Image":"debian-12","CPU":1,"RAM":2,"Disk":3}` {
		t.Fatal("changed legacy transfer digest", string(data), err)
	}
	offline := online
	offline.Offline = true
	if targetManifest(req, offline) != offline {
		t.Fatal("omitted internet re-enabled offline guest")
	}
	replacement := replacementTarget(req, offline)
	if replacement.AllowInternet == nil || replacement.GetAllowInternet() || req.AllowInternet != nil {
		t.Fatal("lost previous policy or mutated reinstall target")
	}
	req.AllowInternet = proto.Bool(true)
	if targetManifest(req, offline) != online || !replacementTarget(req, offline).GetAllowInternet() {
		t.Fatal("explicit enable ignored")
	}
	req.AllowInternet = proto.Bool(false)
	if targetManifest(req, online) != offline || replacementTarget(req, online).GetAllowInternet() {
		t.Fatal("explicit disable ignored")
	}
}

func offlinePolicy(t *testing.T) (internetPolicy, *[]bool) {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "guest")
	makeDisk(t, dir, "disk")
	if err := os.WriteFile(filepath.Join(dir, "instance.json"), []byte(`{"Image":"debian-12","CPU":1,"RAM":2,"Disk":3,"Offline":true}`), 0600); err != nil {
		t.Fatal(err)
	}
	var rules []bool
	return internetPolicy{dir: dir, apply: func(ctx context.Context, allow bool) error {
		if err := ctx.Err(); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(filepath.Join(dir, pendingInternet)); err != nil {
			t.Fatal("missing durable marker", err)
		}
		rules = append(rules, allow)
		return nil
	}, stop: func(context.Context) error { t.Fatal("unexpected fallback"); return nil }}, &rules
}

func TestInternetBootstrap(t *testing.T) {
	p, rules := offlinePolicy(t)
	installed := []string{"rust", "python"}
	if err := p.bootstrap(t.Context(), installed, func() error {
		if !slices.Equal(*rules, []bool{true}) {
			t.Fatal(*rules)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	offline := manifest{Offline: true}
	if err := p.checkSoftware(offline, offline, []string{"python", "rust"}); err != nil {
		t.Fatal("retry refused", err)
	}
	for _, prev := range []manifest{offline, {}} {
		for _, next := range []manifest{offline, {}} {
			err := p.checkSoftware(prev, next, []string{"cli"})
			if prev.Offline || next.Offline {
				if connect.CodeOf(err) != connect.CodeFailedPrecondition {
					t.Fatal("offline addition permitted", err)
				}
			} else if err != nil {
				t.Fatal(err)
			}
		}
	}
	if !slices.Equal(*rules, []bool{true, false}) {
		t.Fatal(*rules)
	}
	if _, err := os.Stat(filepath.Join(p.dir, pendingInternet)); !errors.Is(err, os.ErrNotExist) {
		t.Fatal(err)
	}
}

func TestInternetCancelledBootstrap(t *testing.T) {
	p, rules := offlinePolicy(t)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	err := p.bootstrap(ctx, []string{"python"}, func() error { cancel(); return ctx.Err() })
	if !errors.Is(err, context.Canceled) || !slices.Equal(*rules, []bool{true, false}) {
		t.Fatal(*rules, err)
	}
	if _, err := os.Stat(filepath.Join(p.dir, bootstrapReceipt)); !errors.Is(err, os.ErrNotExist) {
		t.Fatal(err)
	}
}

func TestInternetInterruptedEdit(t *testing.T) {
	p, rules := offlinePolicy(t)
	failure := errors.New("commit failed")
	if err := p.change(t.Context(), true, false, func() error { return failure }); !errors.Is(err, failure) {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(p.dir, pendingInternet), nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err := p.recover(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := p.recover(t.Context()); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(*rules, []bool{true, false, false}) {
		t.Fatal(*rules)
	}
	if err := p.change(t.Context(), true, false, func() error {
		return os.WriteFile(filepath.Join(p.dir, "instance.json"), []byte(`{"Offline":false}`), 0600)
	}); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(*rules, []bool{true, false, false, true}) {
		t.Fatal(*rules)
	}
}

func TestInternetCutFailureStopsSandbox(t *testing.T) {
	p, _ := offlinePolicy(t)
	stopped := false
	p.apply = func(_ context.Context, allow bool) error {
		if allow {
			return nil
		}
		return errors.New("filter failed")
	}
	p.stop = func(context.Context) error { stopped = true; return nil }
	if err := p.bootstrap(t.Context(), []string{"rust"}, func() error { return nil }); err == nil || !stopped {
		t.Fatal("guest left online after filter failure")
	}
}

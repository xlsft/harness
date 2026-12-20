package sandbox

import (
	"encoding/json"
	"slices"
	"testing"
)

func TestBundle(t *testing.T) {
	netns := "/run/netns/hc-123"
	data, err := bundle("dev-api", netns, 4, 8)
	if err != nil {
		t.Fatal(err)
	}
	var spec struct {
		Root struct {
			Path     string
			Readonly bool
		}
		Process struct {
			Args, Env       []string
			NoNewPrivileges bool
		}
		Mounts []struct{ Type, Source string }
		Linux  struct {
			CgroupsPath string
			Namespaces  []struct{ Type, Path string }
			Resources   struct {
				CPU    struct{ Quota, Period int64 }
				Memory struct{ Limit int64 }
			}
		}
	}
	if err = json.Unmarshal(data, &spec); err != nil {
		t.Fatal(err)
	}
	if spec.Root.Path != "rootfs" || spec.Root.Readonly || !spec.Process.NoNewPrivileges || len(spec.Process.Env) != 1 || !slices.Equal(spec.Process.Args, []string{"/bin/sleep", "infinity"}) {
		t.Fatal(spec)
	}
	if spec.Linux.CgroupsPath != "/harness-cloudhost-dev-api" || spec.Linux.Resources.CPU.Quota != 400000 || spec.Linux.Resources.CPU.Period != 100000 || spec.Linux.Resources.Memory.Limit != 8<<30 {
		t.Fatal(spec.Linux)
	}
	for _, m := range spec.Mounts {
		if m.Type != m.Source || !slices.Contains([]string{"proc", "tmpfs", "sysfs", "devpts"}, m.Type) {
			t.Fatal(m)
		}
	}
	networks := 0
	for _, ns := range spec.Linux.Namespaces {
		if ns.Type == "network" {
			networks++
			if ns.Path != netns {
				t.Fatal(ns)
			}
		} else if ns.Path != "" {
			t.Fatal(ns)
		}
	}
	if networks != 1 {
		t.Fatal(networks)
	}
}

func TestInvalidBundle(t *testing.T) {
	for _, id := range []string{"-help", "../x", "a/b", "", "."} {
		if _, err := bundle(id, "/run/netns/hc", 1, 1); err == nil {
			t.Fatal(id)
		}
		if _, err := Running(t.Context(), id); err == nil {
			t.Fatal(id)
		}
		if err := Stop(t.Context(), id); err == nil {
			t.Fatal(id)
		}
	}
	for _, path := range []string{"", "/proc/1/ns/net", "/run/netns/../a", "/run/netns/.."} {
		if _, err := bundle("a", path, 1, 1); err == nil {
			t.Fatal(path)
		}
	}
	for _, limits := range [][2]uint32{{0, 1}, {1, 0}} {
		if _, err := bundle("a", "/run/netns/hc", limits[0], limits[1]); err == nil {
			t.Fatal(limits)
		}
	}
}

func TestRuntime(t *testing.T) {
	cmd := command(t.Context(), "run", "--detach", "dev")
	if cmd.SysProcAttr == nil || !cmd.SysProcAttr.Setpgid || cmd.Stderr != nil || cmd.Stdout != nil || cmd.Stdin != nil {
		t.Fatal("runsc must not share the cloudhost process group or journal socket")
	}
	if cmd.Path != "/usr/local/bin/runsc" || !slices.Equal(cmd.Args[1:], []string{"--root=/run/harness-cloudhost/runsc", "--platform=systrap", "--network=sandbox", "--overlay2=none", "--ignore-cgroups=false", "run", "--detach", "dev"}) {
		t.Fatal(cmd.Args)
	}
	data := []byte(`[{"id":"dev-api","status":"running"},{"id":"dev","status":"stopped"}]`)
	live, err := runningSet(data)
	if err != nil {
		t.Fatal(err)
	}
	for id, want := range map[string]bool{"dev-api": true, "dev": false, "de": false} {
		if got := live[id]; got != want {
			t.Fatal(id, got, err)
		}
	}
	if _, err := runningSet([]byte("bad")); err == nil {
		t.Fatal("malformed state accepted")
	}
}

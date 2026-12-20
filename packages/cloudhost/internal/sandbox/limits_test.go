package sandbox

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func testGroup(t *testing.T) controller {
	t.Helper()
	dir := t.TempDir()
	for key, value := range map[string]string{
		"cpu.max": "100000 100000", "memory.max": "2147483648", "memory.current": "30000",
		"cpu.stat":      "user_usec 8\nusage_usec 22\nsystem_usec 14\n",
		"cgroup.freeze": "0", "cgroup.events": "populated 1\nfrozen 1\n",
	} {
		if err := os.WriteFile(filepath.Join(dir, key), []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
	}
	return controller(dir)
}

func TestLiveLimits(t *testing.T) {
	c := testGroup(t)
	called := false
	err := c.resize(t.Context(), 2, 1, func() error {
		called = true
		return errors.Join(c.verify("cpu.max", "200000 100000"), c.verify("memory.max", "1073741824"), c.verify("cgroup.freeze", "0"))
	})
	if err != nil || !called {
		t.Fatal(err, called)
	}
}

func TestRollback(t *testing.T) {
	for _, tc := range []struct {
		name     string
		ram      uint32
		used     string
		rejected bool
	}{
		{"shrink", 1, "42", false},
		{"grow", 3, "42", false},
		{"too small", 1, "1073741825", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := testGroup(t)
			if err := c.write("memory.current", tc.used); err != nil {
				t.Fatal(err)
			}
			fault := errors.New("disk failed")
			err := c.resize(t.Context(), 2, tc.ram, func() error {
				if tc.rejected {
					t.Fatal("disk changed before RAM validated")
				}
				return fault
			})
			if tc.rejected {
				fault = ErrMemoryInUse
			}
			if !errors.Is(err, fault) {
				t.Fatal(err)
			}
			if err := errors.Join(c.verify("cpu.max", "100000 100000"), c.verify("memory.max", "2147483648"), c.verify("cgroup.freeze", "0")); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestUsage(t *testing.T) {
	c := testGroup(t)
	cpu, ram := c.usage()
	if cpu == nil || ram == nil || *cpu != 22 || *ram != 30000 {
		t.Fatal(cpu, ram)
	}
	if err := c.write("cpu.stat", "user_usec 3"); err != nil {
		t.Fatal(err)
	}
	if cpu, ram := c.usage(); cpu != nil || ram == nil {
		t.Fatal(cpu, ram)
	}
	if err := c.write("memory.current", "-1"); err != nil {
		t.Fatal(err)
	}
	if _, ram := c.usage(); ram != nil {
		t.Fatal(ram)
	}
}

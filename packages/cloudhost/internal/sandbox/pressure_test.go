package sandbox

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestMemoryPressure(t *testing.T) {
	c := testGroup(t)
	put := func(key, value string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(string(c), key), []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
	}
	put("memory.high", "max")
	if err := c.protectMemory(); err != nil {
		t.Fatal(err)
	}
	if err := c.verify("memory.high", "2013265920"); err != nil {
		t.Fatal(err)
	}
	if err := c.verify("memory.max", "2147483648"); err != nil {
		t.Fatal(err)
	}
	put("memory.current", "2100000000")
	for _, tc := range []struct {
		stat              string
		critical, invalid bool
	}{
		{"anon 20000000\nfile 2080000000\nshmem 10000000", false, false},
		{"anon 100000000\nfile 1950000000\nshmem 1900000000", true, false},
		{"anon bad\nshmem 1900000000", false, true},
	} {
		put("memory.stat", tc.stat)
		got, err := c.critical()
		if got != tc.critical || (err != nil) != tc.invalid {
			t.Fatal(tc, got, err)
		}
	}
	put("memory.max", "max")
	if err := c.protectMemory(); err == nil {
		t.Fatal("unbounded cgroup")
	}
}

func TestGuestPID(t *testing.T) {
	for _, raw := range []string{"", "1", "0", "-1", "2 3", "2\n1", "2147483648", "--all"} {
		if _, err := guestPID([]byte(raw)); err == nil {
			t.Fatal(raw)
		}
	}
	if id, err := guestPID([]byte("42")); id != 42 || err != nil {
		t.Fatal(id, err)
	}
}

func TestPressureTimeoutRestoresThrottle(t *testing.T) {
	c := testGroup(t)
	for k, v := range map[string]string{"memory.stat": "anon 50000000\nshmem 1950000000", "memory.high": "2013265920", "memory.current": "2050000000"} {
		if err := os.WriteFile(filepath.Join(string(c), k), []byte(v), 0600); err != nil {
			t.Fatal(err)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	result := make(chan error, 1)
	go func() { result <- c.unstall(ctx) }()
	deadline := time.Now().Add(time.Second)
	for c.verify("memory.high", "max") != nil {
		if time.Now().After(deadline) {
			t.Fatal("throttle never lifted")
		}
		time.Sleep(time.Millisecond)
	}
	if err := c.verify("memory.max", "2147483648"); err != nil {
		t.Fatal(err)
	}
	if err := c.write("memory.max", "1073741824"); err != nil {
		t.Fatal(err)
	}
	cancel()
	if err := <-result; !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	if err := c.verify("memory.high", "1006632960"); err != nil {
		t.Fatal(err)
	}
}

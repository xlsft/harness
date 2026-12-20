package host

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestRestartPolicy(t *testing.T) {
	now := time.Unix(123, 0)
	var retry restartPolicy
	for _, seconds := range []int{1, 2, 4, 8, 16, 32, 60, 60} {
		if !retry.allow(now) || retry.delay != time.Duration(seconds)*time.Second {
			t.Fatal(seconds, retry)
		}
		now = now.Add(retry.delay)
		if retry.allow(now.Add(-time.Nanosecond)) {
			t.Fatal("retry before deadline")
		}
	}
	if !retry.allow(now.Add(2*time.Minute)) || retry.delay != time.Second {
		t.Fatal("failed to reset backoff")
	}
}

func TestStopCancelsPendingRestart(t *testing.T) {
	s := New(t.TempDir())
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	s.watches["load"] = &watcher{ctx: ctx, cancel: cancel}
	s.gate <- struct{}{}
	result := make(chan error, 1)
	go func() { result <- s.restart(ctx, "load") }()
	s.unwatch("load")
	s.unwatch("load")
	<-s.gate
	select {
	case err := <-result:
		if !errors.Is(err, context.Canceled) || len(s.watches) != 0 {
			t.Fatal(err, s.watches)
		}
	case <-time.After(time.Second):
		t.Fatal("restart blocked after stop")
	}
}

package server_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"connectrpc.com/connect"

	"github.com/xlsft/harness/packages/client/auth"
	"github.com/xlsft/harness/packages/client/bootstrap"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	"github.com/xlsft/harness/packages/client/server"
)

func TestInitializeWhileSchedulesCatchUp(t *testing.T) {
	t.Setenv("HARNESS_NO_SYNC", "")
	started, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		once.Do(func() { close(started) })
		select {
		case <-r.Context().Done():
		case <-release:
			http.Error(w, "offline", http.StatusServiceUnavailable)
		}
	}))
	t.Cleanup(backend.Close)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()

	var ticked atomic.Bool
	h, _ := startScheduling(t, nil, func(s *server.Server) {
		s.ScheduleClock = func() time.Time {
			ticked.Store(true)
			return time.Now()
		}
		s.ScheduleSync = bootstrap.WatchSchedules(ctx, backend.URL, backend.Client(), auth.StaticToken("test"), nil, nil)
	})
	select {
	case <-started:
	case <-time.After(3 * time.Second):
		t.Fatal("schedule catch-up did not start")
	}
	initCtx, stop := context.WithTimeout(ctx, 3*time.Second)
	defer stop()
	if _, err := h.client.Initialize(initCtx, connect.NewRequest(&agentv1.InitializeRequest{})); err != nil {
		t.Fatal(err)
	}
	if ticked.Load() {
		t.Fatal("scheduler ran before initial catch-up finished")
	}
	close(release)
	waitFor(t, "scheduler to start offline", ticked.Load)
}

package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestDesktopCompatibilityBeforeAuthentication(t *testing.T) {
	var calls atomic.Int32
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		calls.Add(1)
		if req.URL.Path != "/api/health" || req.Header.Get("Authorization") != "" {
			t.Errorf("unexpected request %s", req.URL.Path)
		}
		fmt.Fprint(w, `{"version":"2.0.0","minimumVersions":{"desktop":"1.2.0","mobile":"3.0.0"}}`)
	}))
	defer s.Close()
	for _, tc := range []struct {
		version string
		blocked bool
	}{{"", false}, {"1.1.9", true}, {"1.2.0-rc.1", true}, {"1.2.0", false}, {"1.2.1", false}} {
		t.Setenv("HARNESS_DESKTOP_VERSION", tc.version)
		if got := rejectDesktop(context.Background(), s.URL, true); got != tc.blocked {
			t.Fatalf("desktop %q blocked = %v", tc.version, got)
		}
	}
	if calls.Load() != 4 {
		t.Fatal("non-desktop login must not request desktop compatibility")
	}
	t.Setenv("HARNESS_DESKTOP_VERSION", "1.0.0")
	if code := cmdLogin(context.Background(), []string{"--json", s.URL}); code != 1 || calls.Load() != 5 {
		t.Fatalf("outdated desktop attempted authorization, code %d requests %d", code, calls.Load())
	}
}

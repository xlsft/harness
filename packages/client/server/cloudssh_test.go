package server

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/coder/websocket"
)

func TestCloudSSHReadiness(t *testing.T) {
	for status, want := range map[int]connect.Code{
		http.StatusForbidden:          connect.CodePermissionDenied,
		http.StatusPreconditionFailed: connect.CodeFailedPrecondition,
		http.StatusGatewayTimeout:     connect.CodeDeadlineExceeded,
	} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(status)
		}))
		p := &CoreProxy{URL: srv.URL, HTTP: srv.Client(), Tokens: &proxyTokens{token: "hat_fresh"}}
		_, err := p.dialCloudSSH(t.Context(), t.Context(), "instance")
		srv.Close()
		if connect.CodeOf(err) != want {
			t.Errorf("HTTP %d: got %v, want %v", status, err, want)
		}
	}
}

func TestCloudSSHUpgrade(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer hat_fresh" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.URL.Path != "/api/cloud/ssh" || r.Header.Get("Origin") != "" {
			t.Error("unexpected upgrade")
		}
		switch r.URL.Query().Get("instanceId") {
		case "instance+1":
			w.Header().Set("X-Harness-SSH-Host-Key", "test-key")
		case "missing":
		default:
			t.Error("incorrect instance id")
		}
		w.Header().Set("X-Harness-SSH-User", "harness")
		ws, err := websocket.Accept(w, r, nil)
		if err != nil {
			t.Error(err)
			return
		}
		defer ws.CloseNow()
		if r.URL.Query().Get("instanceId") == "missing" {
			return
		}
		if err := ws.Write(r.Context(), websocket.MessageBinary, []byte("ssh")); err != nil {
			t.Error(err)
		}
	}))
	defer srv.Close()
	p := &CoreProxy{URL: srv.URL + "/", HTTP: srv.Client(), Tokens: &proxyTokens{token: "hat_old"}}
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	start, stop := context.WithCancel(ctx)
	c, err := p.dialCloudSSH(start, ctx, "instance+1")
	stop()
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	data := make([]byte, 3)
	if _, err := io.ReadFull(c, data); err != nil || string(data) != "ssh" || c.key != "test-key" {
		t.Fatalf("missing handshake: %v", err)
	}
	if c, err := p.dialCloudSSH(ctx, ctx, "missing"); err == nil {
		c.Close()
		t.Error("upgrade without pinned SSH key accepted")
	}
}

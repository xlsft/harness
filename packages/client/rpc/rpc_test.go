package rpc

import (
	"net"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestClientsReuseConnections(t *testing.T) {
	t.Setenv("HARNESS_RPC_PROTOCOL", "")
	var connections atomic.Int32
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))
	server.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		if state == http.StateNew {
			connections.Add(1)
		}
	}
	server.Start()
	defer server.Close()

	first, second := HTTPClient(server.URL), HTTPClient(server.URL)
	if first == second {
		t.Fatal("clients must keep independent request settings")
	}
	for _, client := range []*http.Client{first, second} {
		resp, err := client.Get(server.URL)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
	}
	if got := connections.Load(); got != 1 {
		t.Fatalf("opened %d connections, want 1", got)
	}
}

func TestProtocolPools(t *testing.T) {
	t.Setenv("HARNESS_RPC_PROTOCOL", "")
	standard := HTTPClient("https://example.test").Transport
	t.Setenv("HARNESS_RPC_PROTOCOL", "grpc")
	for _, url := range []string{"http://example.test", "https://example.test"} {
		transport := HTTPClient(url).Transport.(*http.Transport)
		p := transport.Protocols
		cleartext := url == "http://example.test"
		if transport == standard || transport != HTTPClient(url).Transport || p.HTTP1() || p.HTTP2() == cleartext || p.UnencryptedHTTP2() != cleartext {
			t.Fatalf("wrong transport pool for %s: %v", url, p)
		}
	}
}

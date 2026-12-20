package browser

import (
	"encoding/json"
	"testing"
)

type navigationTransport struct {
	transport
	c       *conn
	replies []string
	calls   int
}

func (n *navigationTransport) send(data []byte) error {
	var request message
	if err := json.Unmarshal(data, &request); err != nil {
		return err
	}
	n.calls++
	response := n.replies[0]
	n.replies = n.replies[1:]
	n.c.mu.Lock()
	reply := n.c.pending[request.ID]
	delete(n.c.pending, request.ID)
	n.c.mu.Unlock()
	reply <- message{Result: json.RawMessage(response)}
	return nil
}

func TestInitialNavigationRetry(t *testing.T) {
	const closed = `{"errorText":"net::ERR_CONNECTION_CLOSED"}`
	const ok = `{"loaderId":"next"}`
	for _, tc := range []struct {
		name, from, url string
		replies         []string
		wantError       bool
	}{
		{"recovers", "about:blank", "https://example.org", []string{closed, ok}, false},
		{"stops after one retry", "about:blank", "https://example.org", []string{closed, closed}, true},
		{"certificate error", "about:blank", "https://example.org", []string{`{"errorText":"net::ERR_CERT_AUTHORITY_INVALID"}`}, true},
		{"already browsing", "https://example.org", "https://example.com", []string{closed}, true},
		{"plain HTTP", "about:blank", "http://example.org", []string{closed}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			wire := &navigationTransport{replies: tc.replies}
			wire.c = &conn{t: wire, pending: make(map[int64]chan message)}
			b := newBrowser(nil, "nav")
			b.conn, b.running, b.active = wire.c, true, "one"
			b.tabs = map[string]*tab{"one": {id: "one", session: "session", url: tc.from, ready: true}}
			_, err := b.Navigate(t.Context(), tc.url, false)
			if (err != nil) != tc.wantError || wire.calls != len(tc.replies) {
				t.Fatalf("calls=%d err=%v", wire.calls, err)
			}
		})
	}
}

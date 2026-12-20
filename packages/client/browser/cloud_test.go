package browser

import (
	"context"
	"encoding/base64"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/xlsft/harness/packages/client/tools"
)

type previewGuest struct {
	t       *testing.T
	address string
}

func (g previewGuest) PreviewName(context.Context, string) (string, error) { return "dev", nil }
func (g previewGuest) DialPreview(ctx context.Context, session, name string, port int) (net.Conn, error) {
	if session != "sess-cloud" || name != "dev" || port != 5173 {
		g.t.Errorf("unexpected guest %s %s %d", session, name, port)
	}
	return (&net.Dialer{}).DialContext(ctx, "tcp", g.address)
}

func TestLiveCloudPreview(t *testing.T) {
	m, _ := liveManager(t)
	got := make(chan string, 1)
	guest := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != "dev.harness.host:5173" || r.Header.Get("Proxy-Authorization") != "" {
			t.Errorf("bad guest headers %s", r.Host)
		}
		if r.URL.Path == "/live" {
			if r.Header.Get("Origin") != "http://dev.harness.host:5173" {
				t.Errorf("bad origin %q", r.Header.Get("Origin"))
			}
			c, err := websocket.Accept(w, r, nil)
			if err != nil {
				t.Error(err)
				return
			}
			defer c.CloseNow()
			_, data, err := c.Read(r.Context())
			if err != nil {
				t.Error(err)
				return
			}
			got <- string(data)
			return
		}
		w.Header().Set("Content-Type", "text/html")
		w.Write([]byte(`<title>Preview</title><script>const ws=new WebSocket("ws://dev.harness.host:5173/live");ws.onopen=()=>ws.send("ok")</script>`))
	}))
	defer guest.Close()
	m.Cloud = previewGuest{t, guest.Listener.Addr().String()}
	b, err := m.CloudSession("sess-cloud")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	if _, err := b.NewTab(ctx, "http://dev.harness.host:5173/"); err != nil {
		t.Fatal(err)
	}
	select {
	case <-got:
	case <-ctx.Done():
		t.Fatal("first cloud tab failed")
	}
	r, err := b.Navigate(ctx, "http://dev.harness.host:5173/", true)
	if err != nil || r.Title != "Preview" {
		t.Fatalf("navigate %+v %v", r, err)
	}
	select {
	case msg := <-got:
		if msg != "ok" {
			t.Fatal(msg)
		}
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
}

func TestCloudPreviewIsolation(t *testing.T) {
	p := &previewProxy{password: "unique"}
	for _, tc := range []struct {
		u, password string
		status      int
	}{
		{"http://dev.harness.host:5173/", "other", 407},
		{"http://127.0.0.1:5173/", "unique", 403},
		{"http://dev.harness.host.attacker:5173/", "unique", 403},
		{"http://sub.dev.harness.host:5173/", "unique", 403},
		{"http://dev.harness.host:65536/", "unique", 403},
	} {
		req := httptest.NewRequest("GET", tc.u, nil)
		req.Header.Set("Proxy-Authorization", "Basic "+base64.StdEncoding.EncodeToString([]byte("session:"+tc.password)))
		w := httptest.NewRecorder()
		p.ServeHTTP(w, req)
		if w.Code != tc.status {
			t.Errorf("%s: %d", tc.u, w.Code)
		}
	}
	m := &Manager{Dir: t.TempDir(), Cloud: previewGuest{t, ""}}
	defer m.Close()
	b, err := m.CloudSession("cloud")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := m.Session("cloud"); err == nil {
		t.Fatal("shared profile with local session")
	}
	if _, err := m.CloudSession(".."); err == nil {
		t.Fatal("path accepted")
	}
	for _, u := range []string{"file:///etc/hosts", "http://localhost:3000/", "http://host.internal/", "https://foo.bar.harness.host/", "http://user@dev.harness.host:3000/"} {
		if _, err := b.NewTab(t.Context(), u); err != errCloudURL {
			t.Errorf("allowed %s", u)
		}
		if _, err := b.Navigate(t.Context(), u, false); err != errCloudURL {
			t.Errorf("allowed %s", u)
		}
	}
	if err := b.UseRealChrome(t.Context(), true); err == nil {
		t.Error("attached browser allowed")
	}
}

func TestCloudGuestBridge(t *testing.T) {
	local := &Manager{Dir: t.TempDir(), Cloud: previewGuest{t, ""}}
	defer local.Close()
	h := local.CloudHandler(func(ctx context.Context, id string) bool { return id == "bound" })
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test" {
			w.WriteHeader(401)
			return
		}
		h.ServeHTTP(w, r)
	}))
	defer srv.Close()
	guest := &Manager{Guest: &GuestBridge{Endpoint: srv.URL, Token: "test"}}
	env := &tools.Env{SessionID: "bound"}
	for _, tool := range guest.Tools() {
		switch tool.Name() {
		case ToolTabs:
			res := tool.Run(t.Context(), env, tools.Call{})
			if res.IsError || !strings.Contains(res.Content[0].Text, "dev.harness.host:") {
				t.Fatalf("hint %+v", res)
			}
			if !tool.Run(t.Context(), &tools.Env{SessionID: "different"}, tools.Call{}).IsError {
				t.Error("wrong session allowed")
			}
		case ToolNavigate:
			hints := tool.(tools.PermissionHinter).PermissionHints(t.Context(), env, tools.Call{Input: []byte(`{"url":"dev.harness.host:5173"}`)})
			if hints.URL != "http://dev.harness.host:5173" {
				t.Errorf("permission hints %+v", hints)
			}
		}
	}
	if guest.Lookup("bound") != nil || local.Lookup("bound") == nil || local.Lookup("different") != nil {
		t.Error("session isolation")
	}
}

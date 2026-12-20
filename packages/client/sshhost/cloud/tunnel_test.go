package cloud

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestBootstrap(t *testing.T) {
	const reverse = "127.0.0.1:1234"
	valid := Bootstrap{Server: "http://" + reverse, Origin: "vscode-webview://editor", Token: nonce(), BrokerToken: nonce(), BrowserToken: nonce()}
	if err := valid.Validate(reverse); err != nil {
		t.Fatal(err)
	}
	for name, change := range map[string]func(*Bootstrap){
		"other port":      func(b *Bootstrap) { b.Server = "http://127.0.0.1:1235" },
		"origin wildcard": func(b *Bootstrap) { b.Origin = "vscode-webview://*" },
		"origin user":     func(b *Bootstrap) { b.Origin = "https://user@host" },
		"duplicate":       func(b *Bootstrap) { b.BrokerToken = b.BrowserToken },
		"weak":            func(b *Bootstrap) { b.Token = "weak" },
	} {
		b := valid
		change(&b)
		if err := b.Validate(reverse); err == nil {
			t.Errorf("accepted %s", name)
		}
	}
	valid.Server = "http://0.0.0.0:1234"
	if valid.Validate("0.0.0.0:1234") == nil {
		t.Error("nonloopback bind accepted")
	}
}

func TestReverseCapabilities(t *testing.T) {
	b := Bootstrap{BrokerToken: nonce(), BrowserToken: nonce(), Token: nonce()}
	handler := func(status int) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("Authorization") != "" {
				t.Error("tunnel bearer forwarded")
			}
			w.WriteHeader(status)
		}
	}
	h := reverseHandler(b, handler(200), handler(204))
	const browser = "/api/cloud/browser"
	for _, c := range []struct {
		path, token, origin string
		want                int
	}{
		{browser, b.BrowserToken, "", 204},
		{browser, b.BrokerToken, "", 401},
		{"/rpc", b.BrokerToken, "", 200},
		{"/rpc", b.BrowserToken, "", 401},
		{"/rpc", b.Token, "", 401},
		{"/rpc", b.BrokerToken, "http://localhost:1234", 401},
	} {
		req := httptest.NewRequest("POST", c.path, nil)
		req.Header.Set("Authorization", "Bearer "+c.token)
		req.Header.Set("Origin", c.origin)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != c.want {
			t.Errorf("%s: got %d, want %d", c.path, rec.Code, c.want)
		}
	}
}

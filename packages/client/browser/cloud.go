package browser

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// CloudPreview connects a session to the server-authorized loopback services of its bound instance.
type CloudPreview interface {
	PreviewName(context.Context, string) (string, error)
	DialPreview(ctx context.Context, sessionID, name string, port int) (net.Conn, error)
}

const previewSuffix = ".harness.host"

var labelPattern = regexp.MustCompile("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")

var errCloudURL = errors.New("cloud browser only allows the bound instance address")

func cloudURL(raw string) bool {
	if raw == "about:blank" {
		return true
	}
	u, err := url.Parse(raw)
	if err != nil || u.User != nil || (u.Scheme != "http" && u.Scheme != "https" && u.Scheme != "ws" && u.Scheme != "wss") {
		return false
	}
	name, ok := strings.CutSuffix(strings.ToLower(u.Hostname()), previewSuffix)
	return ok && labelPattern.MatchString(name)
}

func previewHost(host string) bool {
	host = strings.TrimRight(strings.ToLower(host), ".")
	return host == "harness.host" || strings.HasSuffix(host, previewSuffix)
}

func previewURL(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && previewHost(u.Hostname())
}

func (b *Browser) previewHint(ctx context.Context) string {
	if !b.cloud || b.m.Cloud == nil {
		return ""
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	name, err := b.m.Cloud.PreviewName(ctx, b.sessionID)
	name = strings.ToLower(name)
	if err != nil || !labelPattern.MatchString(name) {
		return ""
	}
	return "For this session's cloud instance, use BrowserNavigate with http://" + name + previewSuffix + ":<port>/ to open a running service. localhost refers to the client.\n"
}

type previewProxy struct {
	cloud                        CloudPreview
	sessionID, address, password string
	ctx                          context.Context
	cancel                       context.CancelFunc
	server                       *http.Server
}

func startPreviewProxy(cloud CloudPreview, sessionID string) (*previewProxy, error) {
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(context.Background())
	p := &previewProxy{cloud: cloud, sessionID: sessionID, address: ln.Addr().String(), password: rand.Text(), ctx: ctx, cancel: cancel}
	p.server = &http.Server{Handler: p, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second, BaseContext: func(net.Listener) context.Context { return ctx }}
	go p.server.Serve(ln)
	return p, nil
}

func (p *previewProxy) close() {
	p.cancel()
	p.server.Close()
}

func (p *previewProxy) authenticate(c *conn, session string, params json.RawMessage) {
	var e struct {
		RequestID     string
		AuthChallenge struct{ Source, Origin, Realm, Scheme string }
	}
	if json.Unmarshal(params, &e) != nil {
		return
	}
	auth := map[string]string{"response": "Default"}
	ch := e.AuthChallenge
	if ch.Source == "Proxy" && strings.TrimSuffix(ch.Origin, "/") == "http://"+p.address && ch.Realm == "Harness" && strings.EqualFold(ch.Scheme, "basic") {
		auth = map[string]string{"response": "ProvideCredentials", "username": "session", "password": p.password}
	}
	ctx, cancel := context.WithTimeout(p.ctx, 5*time.Second)
	defer cancel()
	_ = c.Call(ctx, session, "Fetch.continueWithAuth", map[string]any{"requestId": e.RequestID, "authChallengeResponse": auth}, nil)
}

func (p *previewProxy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	expected := "Basic " + base64.StdEncoding.EncodeToString([]byte("session:"+p.password))
	if subtle.ConstantTimeCompare([]byte(r.Header.Get("Proxy-Authorization")), []byte(expected)) != 1 {
		w.Header().Set("Proxy-Authenticate", `Basic realm="Harness"`)
		w.WriteHeader(http.StatusProxyAuthRequired)
		return
	}
	name, ok := strings.CutSuffix(strings.ToLower(r.URL.Hostname()), previewSuffix)
	port, err := strconv.Atoi(r.URL.Port())
	if r.URL.Port() == "" && r.URL.Scheme == "http" {
		port, err = 80, nil
	}
	if !ok || !labelPattern.MatchString(name) || err != nil || port < 1 || port > 65535 || r.URL.User != nil || r.Host != r.URL.Host || (r.Method != http.MethodConnect && r.URL.Scheme != "http") {
		http.Error(w, "Invalid preview destination", http.StatusForbidden)
		return
	}
	remote, err := p.cloud.DialPreview(r.Context(), p.sessionID, name, port)
	if err != nil {
		http.Error(w, "Cloud preview unavailable", http.StatusBadGateway)
		return
	}
	defer remote.Close()
	stop := context.AfterFunc(p.ctx, func() { remote.Close() })
	defer stop()
	if r.Method == http.MethodConnect {
		local, rw, err := http.NewResponseController(w).Hijack()
		if err != nil {
			return
		}
		defer local.Close()
		if _, err = local.Write([]byte("HTTP/1.1 200 Connection Established\r\n\r\n")); err != nil {
			return
		}
		go func() { io.Copy(remote, rw.Reader); remote.Close() }()
		io.Copy(local, remote)
		return
	}
	// Transport receives exactly the reserved connection. No DNS, redirects or proxy credentials reach the guest.
	r.Header.Del("Proxy-Authorization")
	proxy := httputil.ReverseProxy{
		Rewrite:   func(*httputil.ProxyRequest) {},
		Transport: &http.Transport{DisableKeepAlives: true, DialContext: func(context.Context, string, string) (net.Conn, error) { return remote, nil }},
	}
	proxy.ServeHTTP(w, r)
}

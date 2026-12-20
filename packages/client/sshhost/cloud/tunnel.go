// Package cloud connects an authenticated, instance-bound websocket to one guest AgentService.
package cloud

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"

	"golang.org/x/crypto/ssh"
)

// Bootstrap contains connection-local capabilities only. Never send account credentials here.
type Bootstrap struct {
	Token        string `json:"token"`
	Origin       string `json:"origin"`
	Server       string `json:"server"`
	BrokerToken  string `json:"brokerToken"`
	BrowserToken string `json:"browserToken"`
}

// Validate binds the guest to the loopback listener allocated by the SSH server.
func (b Bootstrap) Validate(reverse string) error {
	addr, err := netip.ParseAddrPort(reverse)
	if err != nil || addr.Addr() != netip.MustParseAddr("127.0.0.1") || addr.Port() == 0 || b.Server != "http://"+addr.String() {
		return errors.New("invalid cloud reverse endpoint")
	}
	for _, t := range []string{b.Token, b.BrokerToken, b.BrowserToken} {
		if data, err := hex.DecodeString(t); err != nil || len(data) != 32 {
			return errors.New("invalid tunnel token")
		}
	}
	if b.Token == b.BrokerToken || b.Token == b.BrowserToken || b.BrowserToken == b.BrokerToken {
		return errors.New("duplicate tunnel token")
	}
	if b.Origin != "" {
		u, err := url.Parse(b.Origin)
		if err != nil || len(b.Origin) > 2048 || u.Host == "" || u.Scheme == "" || u.User != nil || u.Scheme+"://"+u.Host != b.Origin || strings.ContainsAny(b.Origin, "*, ") {
			return errors.New("invalid cloud UI origin")
		}
	}
	return nil
}

// Ready is emitted once the guest's authenticated TCP listener is bound.
type Ready struct {
	Port uint16 `json:"port"`
}

// Endpoint identifies a local loopback tunnel protected by a fresh bearer.
type Endpoint struct{ URL, Token string }

func nonce() string {
	var secret [32]byte
	rand.Read(secret[:])
	return hex.EncodeToString(secret[:])
}

func reverseHandler(b Bootstrap, broker, browser http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next, token := broker, b.BrokerToken
		if r.URL.Path == "/api/cloud/browser" {
			next, token = browser, b.BrowserToken
		}
		if r.Header.Get("Origin") != "" || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+token)) != 1 {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		r.Header.Del("Authorization")
		next.ServeHTTP(w, r)
	})
}

// Start authenticates the SSH server against the trusted upgrade header. The
// server already authenticated the caller before opening this one SSH stream.
func Start(ctx context.Context, cancel context.CancelFunc, raw net.Conn, hostKey, origin string, broker, browser http.Handler) (Endpoint, error) {
	context.AfterFunc(ctx, func() { raw.Close() })
	key, _, _, rest, err := ssh.ParseAuthorizedKey([]byte(hostKey))
	if err != nil || len(rest) > 0 {
		return Endpoint{}, errors.New("invalid instance SSH key")
	}
	conn, chans, reqs, err := ssh.NewClientConn(raw, "harness", &ssh.ClientConfig{User: "harness", HostKeyCallback: ssh.FixedHostKey(key)})
	if err != nil {
		return Endpoint{}, fmt.Errorf("instance SSH handshake: %w", err)
	}
	return StartAgent(ctx, cancel, ssh.NewClient(conn, chans, reqs), origin, broker, browser)
}

// StartAgent runs a service-only agent over an authenticated SSH connection.
// It owns the connection for the lifetime of ctx, calling cancel if either
// listener, the session or the connection fails.
func StartAgent(ctx context.Context, cancel context.CancelFunc, client *ssh.Client, origin string, broker, browser http.Handler) (_ Endpoint, err error) {
	context.AfterFunc(ctx, func() { client.Close() })
	defer func() {
		if err != nil {
			cancel()
		}
	}()
	reverse, err := client.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return Endpoint{}, fmt.Errorf("instance reverse listener: %w", err)
	}
	b := Bootstrap{Token: nonce(), BrokerToken: nonce(), BrowserToken: nonce(), Server: "http://" + reverse.Addr().String(), Origin: origin}
	if err := b.Validate(reverse.Addr().String()); err != nil {
		return Endpoint{}, err
	}
	srv := &http.Server{Handler: reverseHandler(b, broker, browser), ReadHeaderTimeout: 10 * time.Second, BaseContext: func(net.Listener) context.Context { return ctx }}
	context.AfterFunc(ctx, func() { srv.Close() })
	go func() { defer cancel(); _ = srv.Serve(reverse) }()
	session, err := client.NewSession()
	if err != nil {
		return Endpoint{}, err
	}
	in, err := session.StdinPipe()
	if err != nil {
		return Endpoint{}, err
	}
	out, err := session.StdoutPipe()
	if err != nil {
		return Endpoint{}, err
	}
	if err := session.Start("harness-client"); err != nil {
		return Endpoint{}, err
	}
	go func() { defer cancel(); _ = session.Wait() }()
	if err := json.NewEncoder(in).Encode(b); err != nil {
		return Endpoint{}, err
	}
	var ready Ready
	if err := json.NewDecoder(io.LimitReader(out, 1024)).Decode(&ready); err != nil || ready.Port == 0 {
		return Endpoint{}, errors.New("guest AgentService did not start")
	}
	go io.Copy(io.Discard, out)
	dst := "127.0.0.1:" + strconv.Itoa(int(ready.Port))
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return Endpoint{}, err
	}
	context.AfterFunc(ctx, func() { l.Close() })
	go func() {
		defer cancel()
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			go forward(ctx, c, client, dst)
		}
	}()
	return Endpoint{URL: "http://" + l.Addr().String(), Token: b.Token}, nil
}

func forward(ctx context.Context, local net.Conn, client *ssh.Client, dst string) {
	defer local.Close()
	remote, err := client.DialContext(ctx, "tcp", dst)
	if err != nil {
		return
	}
	defer remote.Close()
	stop := context.AfterFunc(ctx, func() { local.Close() })
	defer stop()
	go func() {
		_, _ = io.Copy(remote, local)
		if w, ok := remote.(interface{ CloseWrite() error }); ok {
			_ = w.CloseWrite()
		} else {
			remote.Close()
		}
	}()
	_, _ = io.Copy(local, remote)
}

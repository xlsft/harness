package cloudssh

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"testing"
	"time"

	"github.com/xlsft/harness/packages/client/sshhost/cloud"
	"golang.org/x/crypto/ssh"
)

// TestCloudSSHAgentHelper runs as the restricted guest child process. It
// performs an authenticated reverse request before exposing its own listener.
func TestCloudSSHAgentHelper(t *testing.T) {
	addr := os.Getenv("TEST_CLOUD_REVERSE")
	if addr == "" {
		return
	}
	var b cloud.Bootstrap
	if err := json.NewDecoder(os.Stdin).Decode(&b); err != nil {
		t.Fatal(err)
	}
	if err := b.Validate(addr); err != nil {
		t.Fatal(err)
	}
	req, err := http.NewRequest(http.MethodGet, b.Server+"/gateway", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+b.BrokerToken)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != 204 {
		t.Fatal("reverse handshake failed")
	}
	agent := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+b.Token {
			w.WriteHeader(401)
			return
		}
		fmt.Fprint(w, "agent")
	}))
	defer agent.Close()
	if err := json.NewEncoder(os.Stdout).Encode(cloud.Ready{Port: uint16(agent.Listener.Addr().(*net.TCPAddr).Port)}); err != nil {
		t.Fatal(err)
	}
	io.Copy(io.Discard, os.Stdin)
}

func TestCloudSSHAgent(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	wire, err := net.Dial("tcp", listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer wire.Close()
	guest, err := listener.Accept()
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() {
		done <- serve(ctx, guest, func(ctx context.Context, addr string) *exec.Cmd {
			cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestCloudSSHAgentHelper$")
			cmd.Env = append(os.Environ(), "TEST_CLOUD_REVERSE="+addr)
			return cmd
		})
	}()
	raw := make([]byte, 51)
	if _, err := io.ReadFull(wire, raw); err != nil {
		t.Fatal(err)
	}
	key, err := ssh.ParsePublicKey(raw)
	if err != nil {
		t.Fatal(err)
	}
	broker := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/gateway" || r.Header.Get("Authorization") != "" {
			t.Error("invalid broker request")
		}
		w.WriteHeader(204)
	})
	ep, err := cloud.Start(ctx, cancel, wire, string(ssh.MarshalAuthorizedKey(key)), "http://localhost:3210", broker, http.NotFoundHandler())
	if err != nil {
		t.Fatal(err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, ep.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+ep.Token)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	if err != nil || string(data) != "agent" {
		t.Fatalf("agent handshake: %v %q", err, data)
	}
	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("guest did not exit")
	}
}

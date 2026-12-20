package cloudssh

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"golang.org/x/crypto/ssh"
)

func TestCloudWorker(t *testing.T) {
	port := os.Getenv("HARNESS_TEST_AGENT_PORT")
	if port == "" {
		return
	}
	var req struct{ Server string }
	if json.NewDecoder(os.Stdin).Decode(&req) != nil || req.Server != os.Getenv("HARNESS_TEST_REVERSE") {
		os.Exit(2)
	}
	fmt.Printf("{\"port\":%s,\"ignored\":\"not-public\"}\n", port)
	io.Copy(io.Discard, os.Stdin)
	os.Exit(0)
}

func openGuest(t *testing.T, port int, username string) (*ssh.Client, <-chan error) {
	t.Helper()
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	t.Cleanup(cancel)
	done := make(chan error, 1)
	go func() {
		wire, err := listener.Accept()
		if err != nil {
			done <- err
			return
		}
		done <- serve(ctx, wire, func(ctx context.Context, addr string) *exec.Cmd {
			cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestCloudWorker$")
			cmd.Env = append(os.Environ(), "HARNESS_TEST_REVERSE="+addr, fmt.Sprintf("HARNESS_TEST_AGENT_PORT=%d", port))
			return cmd
		})
	}()
	wire, err := net.DialTimeout("tcp4", listener.Addr().String(), 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { wire.Close() })
	wire.SetDeadline(time.Now().Add(9 * time.Second))
	key := make([]byte, 51)
	if _, err = io.ReadFull(wire, key); err != nil {
		t.Fatal(err)
	}
	pub, err := ssh.ParsePublicKey(key)
	if err != nil || pub.Type() != ssh.KeyAlgoED25519 {
		t.Fatal(err)
	}
	conn, channels, requests, err := ssh.NewClientConn(wire, "harness", &ssh.ClientConfig{User: username, HostKeyCallback: ssh.FixedHostKey(pub)})
	if username != "harness" {
		if err == nil {
			conn.Close()
			t.Fatal("unexpected SSH user accepted")
		}
		return nil, done
	}
	if err != nil {
		t.Fatal(err)
	}
	client := ssh.NewClient(conn, channels, requests)
	t.Cleanup(func() { client.Close() })
	return client, done
}

func TestCloudUser(t *testing.T) {
	_, done := openGuest(t, 0, "root")
	if err := <-done; err == nil {
		t.Fatal("unexpected SSH user accepted")
	}
}

func TestCloudSession(t *testing.T) {
	app, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()
	port := app.Addr().(*net.TCPAddr).Port
	client, done := openGuest(t, port, "harness")
	if c, err := client.Dial("tcp", app.Addr().String()); err == nil {
		c.Close()
		t.Fatal("premature forward")
	}
	for _, dest := range []string{"0.0.0.0:0", "127.0.0.1:10000"} {
		if l, err := client.Listen("tcp", dest); err == nil {
			l.Close()
			t.Fatal("unexpected reverse listener")
		}
	}
	reverse, err := client.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	if l, err := client.Listen("tcp", "127.0.0.1:0"); err == nil {
		l.Close()
		t.Fatal("additional reverse listener")
	}
	sess, err := client.NewSession()
	if err != nil {
		t.Fatal(err)
	}
	if sess.Setenv("HOME", "/") == nil {
		t.Fatal("environment accepted")
	}
	if sess.RequestPty("xterm", 24, 80, nil) == nil {
		t.Fatal("pty accepted")
	}
	if sess.Shell() == nil {
		t.Fatal("interactive shell accepted")
	}
	if sess.Start("harness-client --help") == nil {
		t.Fatal("arbitrary command accepted")
	}
	input, err := sess.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	output, err := sess.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = sess.Start("harness-client"); err != nil {
		t.Fatal(err)
	}
	if _, err := fmt.Fprintf(input, "{\"server\":%q}\n", reverse.Addr().String()); err != nil {
		t.Fatal(err)
	}
	var result map[string]int
	if err := json.NewDecoder(output).Decode(&result); err != nil || len(result) != 1 || result["port"] != port {
		t.Fatal("invalid readiness", result, err)
	}
	if extra, err := client.NewSession(); err == nil {
		extra.Close()
		t.Fatal("second session permitted")
	}
	for _, dest := range []string{reverse.Addr().String(), strings.Replace(app.Addr().String(), "127.0.0.1", "127.0.0.2", 1)} {
		if c, err := client.Dial("tcp", dest); err == nil {
			c.Close()
			t.Fatal("unexpected destination")
		}
	}
	direct, err := client.Dial("tcp", app.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	peer, err := app.Accept()
	if err != nil {
		t.Fatal(err)
	}
	exchange(t, direct, peer)
	back, err := net.DialTimeout("tcp", reverse.Addr().String(), 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	broker, err := reverse.Accept()
	if err != nil {
		t.Fatal(err)
	}
	exchange(t, broker, back)
	client.Close()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(4 * time.Second):
		t.Fatal("SSH worker failed to stop")
	}
}

func exchange(t *testing.T, channel, conn net.Conn) {
	t.Helper()
	defer channel.Close()
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(2 * time.Second))
	payload := []byte{0xff, 0, 3, 9}
	if _, err := channel.Write(payload); err != nil {
		t.Fatal(err)
	}
	buf := make([]byte, len(payload))
	if _, err := io.ReadFull(conn, buf); err != nil || !bytes.Equal(payload, buf) {
		t.Fatal("request", err)
	}
	if _, err := conn.Write(buf); err != nil {
		t.Fatal(err)
	}
	if _, err := io.ReadFull(channel, buf); err != nil || !bytes.Equal(payload, buf) {
		t.Fatal("response", err)
	}
}

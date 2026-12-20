package host

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestTransferSocketValidation(t *testing.T) {
	for _, id := range []string{"", "../run", strings.Repeat("a", 31), strings.Repeat("A", 32), strings.Repeat("a", 32) + "/other"} {
		if _, err := socketPath(t.TempDir(), id); err == nil {
			t.Fatalf("accepted lease %q", id)
		}
	}
	id := strings.Repeat("a", 32)
	path, err := socketPath("/run", id)
	if err != nil || path != "/run/"+id+".sock" {
		t.Fatal(path, err)
	}
	for _, uid := range []int{0, -1, 1<<32 - 1} {
		if l, err := listenTransfer(id, uid); err == nil {
			l.Close()
			t.Fatal("accepted invalid UID")
		}
	}
}

func socketPair(t *testing.T) (*net.UnixConn, net.Conn) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "x")
	l, err := openTransferSocket(path, os.Getuid())
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	c, err := net.DialTimeout("unix", path, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.Close() })
	server, err := l.Accept()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { server.Close() })
	if err := server.SetDeadline(time.Now().Add(5 * time.Second)); err != nil {
		t.Fatal(err)
	}
	client := c.(*net.UnixConn)
	if err := verifyPeer(client, os.Getuid()); err != nil {
		t.Fatal(err)
	}
	if err := verifyPeer(client, os.Getuid()+1); err == nil {
		t.Fatal("wrong server UID")
	}
	return client, server
}

func TestTransferRejectsWrongPeerAndUnlinks(t *testing.T) {
	path := filepath.Join(t.TempDir(), "x")
	l, err := openTransferSocket(path, os.Getuid())
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	fi, err := os.Lstat(path)
	if err != nil || fi.Mode().Perm() != 0600 {
		t.Fatal(fi, err)
	}
	l.(*transferListener).uid++
	c, err := net.DialTimeout("unix", path, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if conn, err := l.Accept(); err == nil {
		conn.Close()
		t.Fatal("accepted unexpected UID")
	}
	if err := l.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(path); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("lease remained", err)
	}
}

func TestTransferFullDuplex(t *testing.T) {
	c, server := socketPair(t)
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	in, stdin := io.Pipe()
	defer stdin.Close()
	out, stdout := io.Pipe()
	defer out.Close()
	done := make(chan error, 1)
	go func() { done <- forwardTransfer(ctx, c, in, stdout) }()
	if _, err := io.WriteString(server, "ready"); err != nil {
		t.Fatal(err)
	}
	buf := make([]byte, 5)
	if _, err := io.ReadFull(out, buf); err != nil || string(buf) != "ready" {
		t.Fatal(string(buf), err)
	}
	if _, err := io.WriteString(stdin, "content"); err != nil {
		t.Fatal(err)
	}
	stdin.Close()
	data, err := io.ReadAll(server)
	if err != nil || string(data) != "content" {
		t.Fatal(string(data), err)
	}
	if _, err := io.WriteString(server, "ack"); err != nil {
		t.Fatal(err)
	}
	server.Close()
	if _, err := io.ReadFull(out, buf[:3]); err != nil || string(buf[:3]) != "ack" {
		t.Fatal(string(buf), err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}

func TestTransferCancellation(t *testing.T) {
	c, _ := socketPair(t)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := forwardTransfer(ctx, c, bytes.NewReader(nil), io.Discard); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

func TestTransferReturnsOnReceiverClose(t *testing.T) {
	c, server := socketPair(t)
	in, stdin := io.Pipe()
	defer stdin.Close()
	server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	if err := forwardTransfer(ctx, c, in, io.Discard); err != nil {
		t.Fatal(err)
	}
}

func TestStaleTransferCleanup(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, strings.Repeat("1", 32)+".sock")
	l, err := openTransferSocket(path, os.Getuid())
	if err != nil {
		t.Fatal(err)
	}
	l.(*transferListener).SetUnlinkOnClose(false)
	if err := l.Close(); err != nil {
		t.Fatal(err)
	}
	keep := filepath.Join(dir, strings.Repeat("2", 32)+".sock")
	if err := os.WriteFile(keep, nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err := removeTransferSockets(dir); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("stale socket", err)
	}
	if _, err := os.Stat(keep); err != nil {
		t.Fatal("non-socket removed", err)
	}
}

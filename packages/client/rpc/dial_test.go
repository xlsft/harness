package rpc

import (
	"context"
	"errors"
	"io"
	"net"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

func TestBackupWinsAndClosesLateSocket(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		late, peer := net.Pipe()
		defer peer.Close()
		winner, other := net.Pipe()
		defer other.Close()
		d := tcpDialer{dial: func(ctx context.Context, network, address string) (net.Conn, error) {
			if network == "tcp4" {
				<-ctx.Done()
				return late, nil
			}
			return winner, nil
		}}
		start := time.Now()
		conn, err := d.DialContext(t.Context(), "tcp", "example.test:443")
		if err != nil || conn != winner || time.Since(start) != backupDelay {
			t.Fatalf("result %v, %v after %v", conn, err, time.Since(start))
		}
		defer conn.Close()
		if _, err := peer.Read(make([]byte, 1)); err != io.EOF {
			t.Fatalf("losing socket was not closed: %v", err)
		}
	})
}

func TestBackupFailureDoesNotCancelPrimary(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		winner, peer := net.Pipe()
		defer peer.Close()
		d := tcpDialer{dial: func(ctx context.Context, network, address string) (net.Conn, error) {
			if network == "tcp4" {
				time.Sleep(2 * backupDelay)
				return winner, nil
			}
			return nil, errors.New("backup failed")
		}}
		conn, err := d.DialContext(t.Context(), "tcp", "example.test:443")
		if err != nil || conn != winner {
			t.Fatalf("primary lost: %v", err)
		}
		conn.Close()
	})
}

func TestDialCancellation(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var calls atomic.Int32
		d := tcpDialer{dial: func(ctx context.Context, network, address string) (net.Conn, error) {
			calls.Add(1)
			<-ctx.Done()
			return nil, ctx.Err()
		}}
		ctx, cancel := context.WithTimeout(t.Context(), backupDelay/2)
		defer cancel()
		if _, err := d.DialContext(ctx, "tcp", "example.test:443"); !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("unexpected error: %v", err)
		}
		if calls.Load() != 1 {
			t.Fatalf("started %d attempts", calls.Load())
		}
	})
}

func TestIPv6Fallback(t *testing.T) {
	listener, err := net.Listen("tcp6", "[::1]:0")
	if err != nil {
		t.Skipf("IPv6 loopback unavailable: %v", err)
	}
	defer listener.Close()
	conn, err := connectTransport.DialContext(t.Context(), "tcp", listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	conn.Close()
}

func TestBothDialsFail(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		primary, backup := errors.New("primary"), errors.New("backup")
		d := tcpDialer{dial: func(ctx context.Context, network, address string) (net.Conn, error) {
			if network == "tcp4" {
				time.Sleep(2 * backupDelay)
				return nil, primary
			}
			return nil, backup
		}}
		_, err := d.DialContext(t.Context(), "tcp", "example.test:443")
		if !errors.Is(err, primary) || !errors.Is(err, backup) {
			t.Fatalf("expected both errors, got %v", err)
		}
	})
}

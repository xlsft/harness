package rpc

import (
	"context"
	"errors"
	"net"
	"time"
)

const (
	dialTimeout = 30 * time.Second
	backupDelay = 450 * time.Millisecond
)

type tcpDialer struct {
	dial func(context.Context, string, string) (net.Conn, error)
}

// DialContext races a fresh source port when a NAT mapping stalls. Only the
// winning socket reaches TLS and HTTP, so even non-idempotent RPCs run once.
func (d *tcpDialer) DialContext(ctx context.Context, network, address string) (net.Conn, error) {
	ctx, cancel := context.WithTimeout(ctx, dialTimeout)
	defer cancel()

	type result struct {
		conn net.Conn
		err  error
	}
	results := make(chan result)
	attempt := func(family string) {
		conn, err := d.dial(ctx, family, address)
		select {
		case results <- result{conn, err}:
		case <-ctx.Done():
			if conn != nil {
				conn.Close()
			}
		}
	}

	primary := network
	if network == "tcp" {
		primary = "tcp4"
	}
	go attempt(primary)
	timer := time.NewTimer(backupDelay)
	defer timer.Stop()
	var firstErr error
	started := false
	for {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-timer.C:
			started = true
			go attempt(network)
		case r := <-results:
			if r.err == nil {
				return r.conn, nil
			}
			if firstErr != nil {
				return nil, errors.Join(firstErr, r.err)
			}
			if !started {
				if primary == network {
					return nil, r.err
				}
				// IPv6-only destinations need the system resolver immediately.
				return d.dial(ctx, network, address)
			}
			firstErr = r.err
		}
	}
}

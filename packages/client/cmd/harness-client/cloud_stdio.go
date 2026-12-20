package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"

	"github.com/xlsft/harness/packages/client/permissions"
	"github.com/xlsft/harness/packages/client/server"
	"github.com/xlsft/harness/packages/client/sshhost/cloud"
)

// runCloudAgent starts one guest agent tied to the SSH session. The only
// credential for upstream requests is an in-memory reverse-tunnel capability.
func runCloudAgent(parent context.Context) error {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	input := bufio.NewReaderSize(os.Stdin, 8192)
	line, err := input.ReadSlice('\n')
	var b cloud.Bootstrap
	if err != nil || json.Unmarshal(line, &b) != nil {
		return errors.New("invalid cloud bootstrap")
	}
	if err := b.Validate(os.Getenv("HARNESS_CLOUD_REVERSE_ADDR")); err != nil {
		return err
	}
	go func() { defer cancel(); _, _ = io.Copy(io.Discard, input) }()
	for name, value := range map[string]string{
		"HARNESS_NO_LOCAL_MODELS": "1",
		"HARNESS_SERVER_URL":      b.Server, "HARNESS_ACCESS_TOKEN": b.BrokerToken,
	} {
		if err := os.Setenv(name, value); err != nil {
			return err
		}
	}
	log := newLogger(false)
	base, email, err := sharedAdapters(b.Server)
	if err != nil {
		return err
	}
	base.Logger = log
	base.FallbackPermissionMode = permissions.ModeAuto
	srv := server.New(base)
	srv.CloudGuest = true
	srv.SetCloudBrowser(b.Server+"/api/cloud/browser", b.BrowserToken)
	srv.UserEmail = email
	srv.Logger = log
	wireServer(ctx, srv, b.Server, false, log, nil)
	// Bootstrap has captured the broker capability. Tools must not inherit it.
	if err := os.Unsetenv("HARNESS_ACCESS_TOKEN"); err != nil {
		return err
	}
	opts := server.TCPOptions{Addr: "127.0.0.1:0", Token: b.Token, OnListen: func(addr net.Addr) {
		if err := json.NewEncoder(os.Stdout).Encode(cloud.Ready{Port: uint16(addr.(*net.TCPAddr).Port)}); err != nil {
			cancel()
		}
	}}
	if b.Origin != "" {
		opts.AllowedOrigins = []string{b.Origin}
	}
	return srv.ServeTCP(ctx, opts)
}

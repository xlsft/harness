// Command cloudhost serves the private HostService over a protected Unix socket or mutually authenticated TLS.
package main

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"flag"
	"log"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"syscall"
	"time"

	"github.com/xlsft/harness/packages/cloudhost/internal/host"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func listen(socket, address, cert, key, ca string) (net.Listener, error) {
	if address != "" {
		if cert == "" || key == "" || ca == "" {
			return nil, errors.New("TCP requires a certificate, key and dedicated client CA")
		}
		pair, err := tls.LoadX509KeyPair(cert, key)
		if err != nil {
			return nil, err
		}
		pem, err := os.ReadFile(ca)
		if err != nil {
			return nil, err
		}
		pool := x509.NewCertPool()
		if !pool.AppendCertsFromPEM(pem) {
			return nil, errors.New("invalid client CA")
		}
		return tls.Listen("tcp", address, &tls.Config{MinVersion: tls.VersionTLS13, NextProtos: []string{"h2", "http/1.1"}, ClientAuth: tls.RequireAndVerifyClientCert, ClientCAs: pool, Certificates: []tls.Certificate{pair}})
	}
	if !filepath.IsAbs(socket) {
		return nil, errors.New("absolute socket path required")
	}
	if fi, err := os.Lstat(socket); err == nil {
		if fi.Mode()&os.ModeSocket == 0 {
			return nil, errors.New("refusing to replace a non-socket")
		}
		c, err := net.DialTimeout("unix", socket, time.Second)
		if err == nil {
			c.Close()
			return nil, errors.New("socket already active")
		}
		if !errors.Is(err, syscall.ECONNREFUSED) {
			return nil, err
		}
		if err = os.Remove(socket); err != nil {
			return nil, err
		}
	}
	l, err := net.Listen("unix", socket)
	if err != nil {
		return nil, err
	}
	if err = os.Chmod(socket, 0660); err != nil {
		l.Close()
		return nil, err
	}
	return l, nil
}

func run() error {
	if len(os.Args) >= 2 && os.Args[1] == "transfer" {
		if len(os.Args) != 3 {
			return errors.New("expected exactly one transfer ID")
		}
		ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGHUP, os.Interrupt)
		defer cancel()
		return host.Transfer(ctx, os.Args[2])
	}
	socket := flag.String("socket", "/run/harness-cloudhost/api/host.sock", "local socket")
	root := flag.String("root", "/var/lib/harness-cloudhost", "private instance storage")
	address := flag.String("listen", "", "external mTLS address instead of local socket")
	cert := flag.String("cert", "", "server certificate")
	key := flag.String("key", "", "server private key")
	ca := flag.String("client-ca", "", "dedicated Harness client CA")
	iops := flag.Uint64("disk-iops", host.DefaultDiskIOPS, "block operations per second per instance, per direction")
	mib := flag.Uint64("disk-mibps", host.DefaultDiskMiBPS, "MiB per second per instance, per direction")
	trim := flag.Duration("trim-interval", host.DefaultTrimInterval, "interval between filesystem trims")
	flag.Parse()
	if *trim <= 0 || *iops == 0 || *iops >= 1<<32-1 || *mib == 0 || *mib >= 1<<44 {
		return errors.New("invalid disk I/O limits or trim interval")
	}
	if runtime.GOARCH != "amd64" || os.Geteuid() != 0 {
		return errors.New("requires Linux amd64 and root")
	}
	if !filepath.IsAbs(*root) || filepath.Clean(*root) == "/" {
		return errors.New("dedicated absolute storage directory required")
	}
	if err := os.MkdirAll(*root, 0700); err != nil {
		return err
	}
	if *address == "" {
		if err := os.MkdirAll(filepath.Dir(*socket), 0750); err != nil {
			return err
		}
	}
	l, err := listen(*socket, *address, *cert, *key, *ca)
	if err != nil {
		return err
	}
	defer l.Close()
	if err := errors.Join(host.CleanupSSH(), host.CleanupTransferSockets()); err != nil {
		return err
	}
	service := host.New(*root)
	service.DiskLimits.IOPS = *iops
	service.DiskLimits.BytesPerSecond = *mib << 20
	if err := service.RecoverInternet(context.Background()); err != nil {
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer cancel()
	service.StartSupervision(ctx)
	go service.TrimDisks(ctx, *trim)
	srv := rpcServer(ctx, service, *address == "")
	done := make(chan error, 1)
	go func() { done <- srv.Serve(l) }()
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		shutdown, stop := context.WithTimeout(context.Background(), 25*time.Second)
		defer stop()
		return srv.Shutdown(shutdown)
	}
}

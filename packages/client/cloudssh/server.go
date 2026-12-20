// Package cloudssh serves exactly one pre-authorized cloud workspace over
// standard I/O. It does not listen for SSH connections or run a shell.
package cloudssh

import (
	"bufio"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/crypto/ssh"
)

const loopback = "127.0.0.1"

type stdio struct{}
type pipeAddress string

func (a pipeAddress) Network() string            { return "stdio" }
func (a pipeAddress) String() string             { return string(a) }
func (stdio) LocalAddr() net.Addr                { return pipeAddress("guest") }
func (stdio) RemoteAddr() net.Addr               { return pipeAddress("cloudhost") }
func (stdio) Read(b []byte) (int, error)         { return os.Stdin.Read(b) }
func (stdio) Write(b []byte) (int, error)        { return os.Stdout.Write(b) }
func (stdio) Close() error                       { return errors.Join(os.Stdin.Close(), os.Stdout.Close()) }
func (stdio) SetReadDeadline(t time.Time) error  { return os.Stdin.SetReadDeadline(t) }
func (stdio) SetWriteDeadline(t time.Time) error { return os.Stdout.SetWriteDeadline(t) }
func (c stdio) SetDeadline(t time.Time) error {
	return errors.Join(c.SetReadDeadline(t), c.SetWriteDeadline(t))
}

type address struct {
	Host string
	Port uint32
}
type forward struct {
	Host       string
	Port       uint32
	Origin     string
	OriginPort uint32
}
type launch func(context.Context, string) *exec.Cmd

// Serve accepts only the private, user-scoped stdio stream created by
// CloudHost. The sole executable and both forwarding destinations are fixed.
func Serve(ctx context.Context) error {
	return serve(ctx, stdio{}, func(ctx context.Context, reverse string) *exec.Cmd {
		cmd := exec.CommandContext(ctx, "/usr/local/bin/harness-client", "cloud-stdio")
		cmd.Env = append(os.Environ(), "HARNESS_CLOUD_REVERSE_ADDR="+reverse)
		return cmd
	})
}

func serve(parent context.Context, wire net.Conn, start launch) error {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	defer wire.Close()
	stop := context.AfterFunc(ctx, func() { wire.Close() })
	defer stop()
	_, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return err
	}
	signer, err := ssh.NewSignerFromKey(private)
	if err != nil {
		return err
	}
	// The public key is consumed by the authenticated HostService before the
	// SSH handshake starts. No private key or guest credentials are exported.
	if _, err = wire.Write(signer.PublicKey().Marshal()); err != nil {
		return err
	}
	config := &ssh.ServerConfig{NoClientAuth: true, NoClientAuthCallback: func(m ssh.ConnMetadata) (*ssh.Permissions, error) {
		if m.User() != "harness" {
			return nil, errors.New("unexpected SSH user")
		}
		return &ssh.Permissions{}, nil
	}}
	config.AddHostKey(signer)
	server, channels, requests, err := ssh.NewServerConn(wire, config)
	if err != nil {
		return err
	}
	defer server.Close()
	var clientPort atomic.Uint32
	var reverse net.Listener
	var session bool
	var workers sync.WaitGroup
	defer func() {
		cancel()
		if reverse != nil {
			reverse.Close()
		}
		server.Close()
		workers.Wait()
	}()
	for {
		select {
		case <-ctx.Done():
			return nil
		case req, ok := <-requests:
			if !ok {
				return nil
			}
			var dest address
			if err := ssh.Unmarshal(req.Payload, &dest); err != nil || dest.Host != loopback || !req.WantReply {
				req.Reply(false, nil)
				continue
			}
			switch {
			case req.Type == "tcpip-forward" && dest.Port == 0 && reverse == nil && !session:
				listener, err := net.Listen("tcp4", loopback+":0")
				if err != nil {
					req.Reply(false, nil)
					continue
				}
				reverse = listener
				bind := uint32(listener.Addr().(*net.TCPAddr).Port)
				if err := req.Reply(true, ssh.Marshal(struct{ Port uint32 }{bind})); err != nil {
					return err
				}
				workers.Go(func() { reverseLoop(ctx, server, listener, bind, &workers) })
			case req.Type == "cancel-tcpip-forward" && reverse != nil && dest.Port == uint32(reverse.Addr().(*net.TCPAddr).Port):
				reverse.Close()
				req.Reply(true, nil)
			default:
				req.Reply(false, nil)
			}
		case next, ok := <-channels:
			if !ok {
				return nil
			}
			switch next.ChannelType() {
			case "session":
				if session || reverse == nil || len(next.ExtraData()) != 0 {
					next.Reject(ssh.Prohibited, "session unavailable")
					continue
				}
				session = true
				addr := reverse.Addr().String()
				workers.Go(func() { defer cancel(); runSession(ctx, next, addr, start, &clientPort) })
			case "direct-tcpip":
				var request forward
				if ssh.Unmarshal(next.ExtraData(), &request) != nil || request.Host != loopback || request.Port == 0 || request.Port != clientPort.Load() {
					next.Reject(ssh.Prohibited, "destination unavailable")
					continue
				}
				workers.Go(func() { direct(ctx, next, request.Port) })
			default:
				next.Reject(ssh.Prohibited, "unsupported channel")
			}
		}
	}
}

func runSession(ctx context.Context, next ssh.NewChannel, addr string, start launch, port *atomic.Uint32) {
	channel, requests, err := next.Accept()
	if err != nil {
		return
	}
	defer channel.Close()
	for request := range requests {
		var execRequest struct{ Command string }
		if request.Type != "exec" || ssh.Unmarshal(request.Payload, &execRequest) != nil || execRequest.Command != "harness-client" {
			request.Reply(false, nil)
			continue
		}
		childCtx, cancel := context.WithCancel(ctx)
		defer cancel()
		cmd := start(childCtx, addr)
		input, err := cmd.StdinPipe()
		if err != nil {
			return
		}
		defer input.Close()
		output, err := cmd.StdoutPipe()
		if err != nil {
			return
		}
		defer output.Close()
		if cmd.Start() != nil {
			request.Reply(false, nil)
			return
		}
		defer func() { cancel(); input.Close(); output.Close(); cmd.Wait() }()
		if request.Reply(true, nil) != nil {
			return
		}
		go func() {
			for r := range requests {
				r.Reply(false, nil)
			}
			cancel()
		}()
		go func() { io.Copy(input, channel); input.Close() }()
		reader := bufio.NewReader(output)
		line, err := reader.ReadSlice('\n')
		var response struct {
			Port uint32 `json:"port"`
		}
		if err != nil || json.Unmarshal(line, &response) != nil || response.Port == 0 || response.Port > 65535 {
			return
		}
		port.Store(response.Port)
		if _, err := fmt.Fprintf(channel, "{\"port\":%d}\n", response.Port); err != nil {
			return
		}
		// Never forward subprocess logs or credentials onto the control channel.
		io.Copy(io.Discard, reader)
		return
	}
}

func direct(ctx context.Context, next ssh.NewChannel, port uint32) {
	conn, err := (&net.Dialer{Timeout: 10 * time.Second}).DialContext(ctx, "tcp4", net.JoinHostPort(loopback, strconv.Itoa(int(port))))
	if err != nil {
		next.Reject(ssh.ConnectionFailed, "client unavailable")
		return
	}
	channel, reqs, err := next.Accept()
	if err != nil {
		conn.Close()
		return
	}
	bridge(ctx, channel, reqs, conn)
}

func reverseLoop(ctx context.Context, server *ssh.ServerConn, listener net.Listener, port uint32, workers *sync.WaitGroup) {
	for {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		workers.Go(func() {
			origin := conn.RemoteAddr().(*net.TCPAddr)
			data := ssh.Marshal(forward{loopback, port, origin.IP.String(), uint32(origin.Port)})
			channel, reqs, err := server.OpenChannel("forwarded-tcpip", data)
			if err != nil {
				conn.Close()
				return
			}
			bridge(ctx, channel, reqs, conn)
		})
	}
}

func bridge(ctx context.Context, channel ssh.Channel, reqs <-chan *ssh.Request, conn net.Conn) {
	defer channel.Close()
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	go ssh.DiscardRequests(reqs)
	done := make(chan struct{})
	go func() {
		io.Copy(channel, conn)
		channel.CloseWrite()
		close(done)
	}()
	io.Copy(conn, channel)
	conn.(*net.TCPConn).CloseWrite()
	<-done
}

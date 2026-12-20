package host

import (
	"context"
	"errors"
	"io"
	"net/http"
	"os/exec"
	"strconv"
	"time"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
)

const (
	previewFrame     = 64 << 10
	previewLifetime  = time.Hour
	previewHandshake = 15 * time.Second
)

// Run in the user's guest network namespace. Isolated Python ignores
// PYTHONPATH, site packages and the current directory. The only argument
// derived from the request is the decimal port. Independent pumps avoid a
// deadlock when the application is simultaneously sending and receiving.
const previewScript = `
import os, signal, socket, sys, threading
signal.alarm(3600)
sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
sock.settimeout(10)
sock.connect(("127.0.0.1", int(sys.argv[1])))
sock.settimeout(None)
def upload():
    try:
        while data := os.read(0, 65536):
            sock.sendall(data)
    finally:
        sock.shutdown(socket.SHUT_RDWR)
os.write(1, b"1")
threading.Thread(target=upload, daemon=True).start()
while data := sock.recv(65536):
    pending = memoryview(data)
    while pending:
        pending = pending[os.write(1, pending):]
`

type previewHTTPKey struct{}

type previewHTTP struct {
	controller *http.ResponseController
	body       io.ReadCloser
}

// PreviewTransport keeps the short HTTP read deadline until the opening
// frame has been validated and lets the handler interrupt a blocked reader.
func PreviewTransport(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		transport := previewHTTP{controller: http.NewResponseController(w), body: r.Body}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), previewHTTPKey{}, transport)))
	})
}

func previewArgs(port uint32) []string {
	return []string{"/usr/bin/python3", "-I", "-S", "-u", "-c", previewScript, strconv.FormatUint(uint64(port), 10)}
}

type previewStream interface {
	Receive() (*pb.PreviewRequest, error)
	Send(*pb.PreviewResponse) error
}

func previewInput(ctx context.Context, stream previewStream, dst io.Writer) error {
	return copyFrames(ctx, dst, func() ([]byte, error) {
		frame, err := stream.Receive()
		if err != nil {
			return nil, err
		}
		if frame.InstanceId != "" || frame.UserId != "" || frame.Login != "" || frame.Port != 0 {
			return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("expected preview data"))
		}
		return frame.Data, nil
	})
}

func copyFrames(ctx context.Context, dst io.Writer, receive func() ([]byte, error)) error {
	for {
		data, err := receive()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
		if len(data) == 0 || len(data) > previewFrame {
			return connect.NewError(connect.CodeInvalidArgument, errors.New("expected tunnel data"))
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if _, err := dst.Write(data); err != nil {
			return connect.NewError(connect.CodeUnavailable, errors.New("guest input closed"))
		}
	}
}

func previewUnavailable() error {
	return connect.NewError(connect.CodeUnavailable, errors.New("guest tunnel unavailable"))
}

func relayPreview(ctx context.Context, cancel context.CancelFunc, cmd *exec.Cmd, stream previewStream) error {
	return relayGuest(ctx, cancel, cmd, guestTunnel{
		ready: func(output io.Reader) error {
			var ready [1]byte
			if _, err := io.ReadFull(output, ready[:]); err != nil || ready[0] != '1' {
				return previewUnavailable()
			}
			return stream.Send(&pb.PreviewResponse{})
		},
		upload: func(input io.Writer) error { return previewInput(ctx, stream, input) },
		send:   func(data []byte) error { return stream.Send(&pb.PreviewResponse{Data: data}) },
	})
}

type guestTunnel struct {
	ready  func(io.Reader) error
	upload func(io.Writer) error
	send   func([]byte) error
}

func relayGuest(ctx context.Context, cancel context.CancelFunc, cmd *exec.Cmd, tunnel guestTunnel) error {
	input, err := cmd.StdinPipe()
	if err != nil {
		return previewUnavailable()
	}
	defer input.Close()
	output, err := cmd.StdoutPipe()
	if err != nil {
		return previewUnavailable()
	}
	defer output.Close()
	cmd.WaitDelay = 2 * time.Second
	if err := cmd.Start(); err != nil {
		return previewUnavailable()
	}
	defer func() {
		cancel()
		input.Close()
		output.Close()
		cmd.Wait()
	}()
	closePipes := context.AfterFunc(ctx, func() { input.Close(); output.Close() })
	defer closePipes()
	timer := time.AfterFunc(previewHandshake, cancel)
	err = tunnel.ready(output)
	if !timer.Stop() {
		return previewUnavailable()
	}
	if err != nil {
		return err
	}
	finished := make(chan error, 1)
	go func() {
		finished <- tunnel.upload(input)
		cancel()
	}()
	buf := make([]byte, previewFrame)
	for {
		n, err := output.Read(buf)
		if n > 0 {
			if sendErr := tunnel.send(buf[:n]); sendErr != nil {
				return sendErr
			}
		}
		if err != nil {
			select {
			case result := <-finished:
				return result
			default:
			}
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if errors.Is(err, io.EOF) {
				return nil
			}
			return previewUnavailable()
		}
	}
}

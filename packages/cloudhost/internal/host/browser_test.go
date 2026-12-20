package host

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"os"
	"os/exec"
	"testing"
	"time"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
)

type previewPipe struct {
	ctx    context.Context
	input  chan *pb.PreviewRequest
	output chan []byte
}

func (p previewPipe) Receive() (*pb.PreviewRequest, error) {
	select {
	case <-p.ctx.Done():
		return nil, p.ctx.Err()
	case frame, ok := <-p.input:
		if !ok {
			return nil, io.EOF
		}
		return frame, nil
	}
}

func (p previewPipe) Send(frame *pb.PreviewResponse) error {
	select {
	case <-p.ctx.Done():
		return p.ctx.Err()
	case p.output <- bytes.Clone(frame.Data):
		return nil
	}
}

func TestPreviewFrames(t *testing.T) {
	for _, invalid := range []*pb.PreviewRequest{
		{}, {Data: make([]byte, previewFrame+1)}, {Data: []byte{1}, Port: 443}, {Data: []byte{1}, UserId: "other"}, {Data: []byte{1}, InstanceId: "other"}, {Data: []byte{1}, Login: "other"},
	} {
		p := previewPipe{ctx: t.Context(), input: make(chan *pb.PreviewRequest, 2)}
		good := bytes.Repeat([]byte{0, 0xff}, previewFrame/2)
		p.input <- &pb.PreviewRequest{Data: good}
		p.input <- invalid
		close(p.input)
		var output bytes.Buffer
		if err := previewInput(t.Context(), p, &output); connect.CodeOf(err) != connect.CodeInvalidArgument || !bytes.Equal(output.Bytes(), good) {
			t.Fatal("failed to enforce data-only frames", err)
		}
	}
}

func TestPreviewHelper(t *testing.T) {
	if _, err := os.Stat("/usr/bin/python3"); errors.Is(err, os.ErrNotExist) {
		t.Skip("requires Python 3")
	}
	for _, finish := range []string{"guest", "client", "cancel", "unavailable"} {
		t.Run(finish, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
			defer cancel()
			listener, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
			if err != nil {
				t.Fatal(err)
			}
			defer listener.Close()
			listener.SetDeadline(time.Now().Add(8 * time.Second))
			args := previewArgs(uint32(listener.Addr().(*net.TCPAddr).Port))
			cmd := exec.CommandContext(ctx, args[0], args[1:]...)
			pipe := previewPipe{ctx: ctx, input: make(chan *pb.PreviewRequest, 1), output: make(chan []byte, 1)}
			if finish == "unavailable" {
				listener.Close()
				if err := relayPreview(ctx, cancel, cmd, pipe); connect.CodeOf(err) != connect.CodeUnavailable || len(pipe.output) != 0 {
					t.Fatal("unreachable port marked ready", err)
				}
				return
			}
			done := make(chan error, 1)
			go func() { done <- relayPreview(ctx, cancel, cmd, pipe) }()
			peer, err := listener.Accept()
			if err != nil {
				t.Fatal(err)
			}
			defer peer.Close()
			peer.SetDeadline(time.Now().Add(8 * time.Second))
			select {
			case frame := <-pipe.output:
				if len(frame) != 0 {
					t.Fatal("missing empty ready frame")
				}
			case <-ctx.Done():
				t.Fatal("no ready frame")
			}
			data := bytes.Repeat([]byte{0, 0xff, 10, 13}, previewFrame/4)
			pipe.input <- &pb.PreviewRequest{Data: data}
			got := make([]byte, len(data))
			if _, err := io.ReadFull(peer, got); err != nil || !bytes.Equal(data, got) {
				t.Fatal("guest data mismatch", err)
			}
			if _, err := peer.Write(data); err != nil {
				t.Fatal(err)
			}
			var response []byte
			for len(response) < len(data) {
				select {
				case frame := <-pipe.output:
					response = append(response, frame...)
				case <-ctx.Done():
					t.Fatal("response timed out")
				}
			}
			if !bytes.Equal(response, data) {
				t.Fatal("browser data mismatch")
			}
			switch finish {
			case "client":
				close(pipe.input)
			case "guest":
				peer.Close()
			case "cancel":
				cancel()
			}
			select {
			case err := <-done:
				if err != nil && finish != "cancel" {
					t.Fatal(err)
				}
			case <-time.After(3 * time.Second):
				t.Fatal("tunnel did not close promptly")
			}
			if cmd.ProcessState == nil {
				t.Fatal("helper not reaped")
			}
		})
	}
}

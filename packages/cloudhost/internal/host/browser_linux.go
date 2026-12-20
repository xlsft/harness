package host

import (
	"context"
	"errors"
	"io"
	"os"
	"os/exec"
	"time"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"github.com/xlsft/harness/packages/cloudhost/internal/workspace"
	"golang.org/x/crypto/ssh"
)

// Preview opens one loopback connection as the provisioned guest user. The
// tunnel never occupies the lifecycle gate, so a stop can interrupt it.
func (s *Service) Preview(ctx context.Context, stream *connect.BidiStream[pb.PreviewRequest, pb.PreviewResponse]) error {
	first, err := stream.Receive()
	if err != nil {
		return err
	}
	if !validID.MatchString(first.InstanceId) || first.UserId == "" || first.Port == 0 || first.Port > 65535 || len(first.Data) != 0 {
		return connect.NewError(connect.CodeInvalidArgument, errors.New("invalid preview destination"))
	}
	return workspaceTunnel(ctx, previewLifetime, first.InstanceId, first.UserId, previewArgs(first.Port), func(ctx context.Context, cancel context.CancelFunc, cmd *exec.Cmd) error {
		return relayPreview(ctx, cancel, cmd, stream)
	})
}

func supportsSSH() bool {
	info, err := os.Stat(workspace.ClientPath)
	return err == nil && info.Mode().IsRegular() && info.Size() > 0
}

// SSH bridges the guest's fixed stdio server. It never opens an SSH listener
// or accepts executable paths, login credentials or commands from the caller.
func (s *Service) SSH(ctx context.Context, stream *connect.BidiStream[pb.SSHRequest, pb.SSHResponse]) error {
	first, err := stream.Receive()
	if err != nil {
		return err
	}
	if !validID.MatchString(first.InstanceId) || first.UserId == "" || len(first.Data) != 0 {
		return connect.NewError(connect.CodeInvalidArgument, errors.New("invalid SSH destination"))
	}
	if !supportsSSH() {
		return connect.NewError(connect.CodeFailedPrecondition, errors.New("guest client unavailable"))
	}
	return workspaceTunnel(ctx, 0, first.InstanceId, first.UserId, []string{"/usr/local/bin/harness-client", "cloud-ssh-server"}, func(ctx context.Context, cancel context.CancelFunc, cmd *exec.Cmd) error {
		if err := s.with(ctx, first.InstanceId, func(_ string) error {
			return workspace.InstallClient(ctx, first.InstanceId)
		}); err != nil {
			return err
		}
		return relayGuest(ctx, cancel, cmd, guestTunnel{
			ready: func(output io.Reader) error {
				// RFC 8709 wire format: two length-prefixed strings, ssh-ed25519 and the 32-byte public key.
				key := make([]byte, 4+len(ssh.KeyAlgoED25519)+4+32)
				if _, err := io.ReadFull(output, key); err != nil {
					return previewUnavailable()
				}
				pub, err := ssh.ParsePublicKey(key)
				if err != nil || pub.Type() != ssh.KeyAlgoED25519 {
					return previewUnavailable()
				}
				return stream.Send(&pb.SSHResponse{HostKey: key})
			},
			upload: func(input io.Writer) error {
				return copyFrames(ctx, input, func() ([]byte, error) {
					frame, err := stream.Receive()
					if err != nil {
						return nil, err
					}
					if frame.InstanceId != "" || frame.UserId != "" || frame.Login != "" {
						return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("expected SSH data"))
					}
					return frame.Data, nil
				})
			},
			send: func(data []byte) error { return stream.Send(&pb.SSHResponse{Data: data}) },
		})
	})
}

func workspaceTunnel(ctx context.Context, lifetime time.Duration, instanceID, userID string, args []string, relay func(context.Context, context.CancelFunc, *exec.Cmd) error) error {
	// Coding sessions follow the authorized RPC lifetime. Only browser preview
	// connections carry a fixed wall-clock limit.
	var deadline time.Time
	if lifetime > 0 {
		deadline = time.Now().Add(lifetime)
	}
	if transport, ok := ctx.Value(previewHTTPKey{}).(previewHTTP); ok {
		if err := transport.controller.SetReadDeadline(deadline); err != nil {
			return previewUnavailable()
		}
		if err := transport.controller.SetWriteDeadline(deadline); err != nil {
			return previewUnavailable()
		}
		defer transport.body.Close()
	}
	var cancel context.CancelFunc
	if deadline.IsZero() {
		ctx, cancel = context.WithCancel(ctx)
	} else {
		ctx, cancel = context.WithDeadline(ctx, deadline)
	}
	defer cancel()
	cmd, err := workspace.Command(ctx, instanceID, userID, args...)
	if err != nil {
		return connect.NewError(connect.CodePermissionDenied, errors.New("workspace unavailable"))
	}
	return relay(ctx, cancel, cmd)
}

package host

import (
	"context"
	"crypto/sha256"
	"errors"
	"os"
	"os/exec"
	"path/filepath"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"github.com/xlsft/harness/packages/cloudhost/internal/sandbox"
	"github.com/xlsft/harness/packages/cloudhost/internal/workspace"
	"google.golang.org/protobuf/proto"
)

func (s *Service) replacement(id, dir string) replacement {
	return replacement{
		dir:  dir,
		stop: func(ctx context.Context) error { s.unwatch(id); return stop(ctx, id, dir) },
		restart: func(ctx context.Context) error {
			prev, err := loadManifest(dir)
			if err != nil {
				return err
			}
			return s.ensure(ctx, dir, &pb.EnsureRequest{InstanceId: id, ImageId: prev.Image, Vcpu: prev.CPU, RamGib: prev.RAM, DiskGib: prev.Disk, AllowInternet: proto.Bool(!prev.Offline)})
		},
	}
}

func (s *Service) recoverReinstall(ctx context.Context, id, dir string) error {
	return s.replacement(id, dir).recover(ctx)
}

// Reinstall switches to a fresh volume only after an explicitly authorized
// operation. An interrupted switch is rolled back on the next instance call.
func (s *Service) Reinstall(ctx context.Context, req *connect.Request[pb.ReinstallRequest]) (*connect.Response[pb.ReinstallResponse], error) {
	op, m := req.Msg.OperationId, req.Msg.Target
	if op == "" || len(op) > 256 {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("invalid operation ID"))
	}
	if err := validateTarget(m); err != nil {
		return nil, err
	}
	data, err := proto.MarshalOptions{Deterministic: true}.Marshal(m)
	if err != nil {
		return nil, failure(err)
	}
	digest := sha256.Sum256(data)
	err = s.with(ctx, m.InstanceId, func(dir string) error {
		j, err := readJournal(dir)
		if err != nil {
			return err
		}
		if replay, err := j.replay(op, digest); replay {
			return err
		}
		prev, err := loadManifest(dir)
		if errors.Is(err, os.ErrNotExist) {
			return connect.NewError(connect.CodeNotFound, errors.New("instance not found"))
		}
		if err != nil {
			return err
		}
		if prev.Image == m.ImageId || prev.Disk > m.DiskGib {
			return connect.NewError(connect.CodeFailedPrecondition, errors.New("reinstall requires a different image and cannot shrink a disk"))
		}
		info, err := s.Inspect(ctx, nil)
		if err != nil {
			return err
		}
		if len(info.Msg.UnavailableReasons) != 0 {
			return connect.NewError(connect.CodeFailedPrecondition, errors.New("host unavailable"))
		}
		if m.Vcpu > info.Msg.Vcpu || m.RamGib > info.Msg.RamGib || m.DiskGib > info.Msg.DiskFreeGib {
			return connect.NewError(connect.CodeResourceExhausted, errors.New("insufficient capacity for replacement"))
		}
		running, err := sandbox.Running(ctx, m.InstanceId)
		if err != nil {
			return err
		}
		if running {
			if err := workspace.Snapshot(ctx, m.InstanceId); err != nil {
				return err
			}
		}
		return s.replacement(m.InstanceId, dir).replace(ctx, j, op, digest, running, func() error {
			if err := s.ensure(ctx, dir, replacementTarget(m, prev)); err != nil {
				return err
			}
			// The guest filesystem and its backing volume are separate mounts.
			// Flush both before retiring the only copy of the previous image.
			if err := exec.CommandContext(ctx, "sync", "-f", filepath.Join(dir, "rootfs")).Run(); err != nil {
				return err
			}
			for _, name := range []string{"disk.img", "instance.json"} {
				f, err := os.Open(filepath.Join(dir, name))
				if err != nil {
					return err
				}
				if err = errors.Join(f.Sync(), f.Close()); err != nil {
					return err
				}
			}
			live, err := sandbox.Running(ctx, m.InstanceId)
			if err != nil {
				return err
			}
			if !live {
				return errors.New("replacement stopped before commit")
			}
			return nil
		})
	})
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&pb.ReinstallResponse{}), nil
}

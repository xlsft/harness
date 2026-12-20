package host

import (
	"context"
	"errors"
	"os"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"github.com/xlsft/harness/packages/cloudhost/internal/sandbox"
	"github.com/xlsft/harness/packages/cloudhost/internal/software"
	"github.com/xlsft/harness/packages/cloudhost/internal/workspace"
)

// EnsureUser binds the authenticated control plane's stable user ID to a
// guest account. This operation must not start guests or grant network access.
func (s *Service) EnsureUser(ctx context.Context, r *connect.Request[pb.EnsureUserRequest]) (*connect.Response[pb.EnsureUserResponse], error) {
	m := r.Msg
	if !workspace.ValidUser(m.UserId, m.Login) {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("invalid workspace identity"))
	}
	err := s.with(ctx, m.InstanceId, func(dir string) error {
		cfg, err := loadManifest(dir)
		if errors.Is(err, os.ErrNotExist) {
			return connect.NewError(connect.CodeNotFound, errors.New("instance not found"))
		}
		if err != nil {
			return err
		}
		live, err := sandbox.Running(ctx, m.InstanceId)
		if err != nil {
			return err
		}
		if !live {
			return connect.NewError(connect.CodeFailedPrecondition, errors.New("instance is not running"))
		}
		if !cfg.Offline {
			if err := software.InstallWorkspace(ctx, m.InstanceId); err != nil {
				return err
			}
		}
		return workspace.Ensure(ctx, m.InstanceId, m.UserId, m.Login)
	})
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&pb.EnsureUserResponse{}), nil
}

func setupWorkspace(ctx context.Context, id string) guestWorkspace {
	return guestWorkspace{
		installBase:     func() error { return software.InstallWorkspace(ctx, id) },
		installPackages: func(ids []string) error { return software.Install(ctx, id, ids) },
		restore:         func() error { return workspace.Restore(ctx, id) },
		snapshot:        func() error { return workspace.Snapshot(ctx, id) },
	}
}

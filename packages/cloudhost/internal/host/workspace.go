package host

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"

	"connectrpc.com/connect"
)

type guestWorkspace struct {
	installBase     func() error
	installPackages func([]string) error
	restore         func() error
	snapshot        func() error
}

func (w guestWorkspace) stop(running bool, stop func() error) error {
	if running {
		if err := w.snapshot(); err != nil {
			return err
		}
	}
	return stop()
}

func (w guestWorkspace) provision(ctx context.Context, policy internetPolicy, ids []string, fresh, offline bool) error {
	pending := filepath.Join(policy.dir, workspacePending)
	_, err := os.Stat(pending)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	needsWorkspace := fresh || err == nil
	if offline && !fresh {
		if needsWorkspace {
			return connect.NewError(connect.CodeFailedPrecondition, errors.New("offline workspace setup incomplete"))
		}
		return nil
	}
	install := func() error {
		if needsWorkspace {
			if err := w.installBase(); err != nil {
				return err
			}
		}
		if len(ids) > 0 {
			if err := w.installPackages(ids); err != nil {
				return err
			}
		}
		if slices.Contains(ids, "podman") {
			return w.restore()
		}
		return nil
	}
	if offline {
		err = policy.bootstrap(ctx, ids, install)
	} else {
		err = install()
	}
	if err != nil {
		return err
	}
	if needsWorkspace {
		if err = os.Remove(pending); err != nil {
			return err
		}
		return syncDirectory(policy.dir)
	}
	return nil
}

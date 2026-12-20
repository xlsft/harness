package host

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"google.golang.org/protobuf/proto"
)

const pendingInternet = "internet.pending"
const bootstrapReceipt = "bootstrap.software"

func targetManifest(m *pb.EnsureRequest, prev manifest) manifest {
	next := manifest{Image: m.ImageId, CPU: m.Vcpu, RAM: m.RamGib, Disk: m.DiskGib, Offline: prev.Offline}
	if m.AllowInternet != nil {
		next.Offline = !*m.AllowInternet
	}
	return next
}

func replacementTarget(m *pb.EnsureRequest, prev manifest) *pb.EnsureRequest {
	if m.AllowInternet != nil {
		return m
	}
	target := proto.CloneOf(m)
	target.AllowInternet = proto.Bool(!prev.Offline)
	return target
}

// Only host-owned state is trusted. The guest cannot forge installation
// receipts or remove the recovery marker by changing its root filesystem.
type internetPolicy struct {
	dir   string
	apply func(context.Context, bool) error
	stop  func(context.Context) error
}

func (p internetPolicy) recover(ctx context.Context) error {
	marker := filepath.Join(p.dir, pendingInternet)
	if _, err := os.Lstat(marker); errors.Is(err, os.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	// The committed manifest decides the outcome, even if the daemon died
	// between changing the packet filter and publishing the new manifest.
	cfg, err := loadManifest(p.dir)
	if err == nil {
		err = p.apply(ctx, !cfg.Offline)
	}
	if err != nil {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
		defer cancel()
		if stopErr := p.stop(cleanup); stopErr != nil {
			return errors.Join(err, stopErr)
		}
	}
	return errors.Join(err, os.Remove(marker))
}

func (p internetPolicy) change(ctx context.Context, allow, temporary bool, commit func() error) (err error) {
	marker := filepath.Join(p.dir, pendingInternet)
	if err = os.WriteFile(marker, nil, 0600); err != nil {
		return err
	}
	if err = syncDirectory(p.dir); err != nil {
		return err
	}
	defer func() {
		if err == nil && !temporary {
			err = os.Remove(marker)
			return
		}
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
		defer cancel()
		err = errors.Join(err, p.recover(cleanup))
	}()
	if err = p.apply(ctx, allow); err != nil {
		return err
	}
	return commit()
}

func softwareSet(ids []string) string {
	sorted := slices.Clone(ids)
	slices.Sort(sorted)
	return strings.Join(sorted, "\n")
}

// An offline create may be retried after its response was lost. Only the
// original verified bundle is a no-op, never a reason to reopen networking.
func (p internetPolicy) checkSoftware(prev, next manifest, ids []string) error {
	if !prev.Offline && !next.Offline {
		return nil
	}
	receipt, err := os.ReadFile(filepath.Join(p.dir, bootstrapReceipt))
	if prev.Offline && next.Offline && err == nil && string(receipt) == softwareSet(ids) {
		return nil
	}
	return connect.NewError(connect.CodeFailedPrecondition, errors.New("internet access is required to install additional software"))
}

func (p internetPolicy) bootstrap(ctx context.Context, ids []string, install func() error) error {
	if err := p.change(ctx, true, true, install); err != nil {
		return err
	}
	f, err := os.OpenFile(filepath.Join(p.dir, bootstrapReceipt), os.O_WRONLY|os.O_CREATE|os.O_EXCL|os.O_SYNC, 0600)
	if err != nil {
		return err
	}
	_, err = f.WriteString(softwareSet(ids))
	return errors.Join(err, f.Close(), syncDirectory(p.dir))
}

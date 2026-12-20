// Package host implements the private, authenticated instance lifecycle.
package host

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"syscall"
	"time"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"github.com/xlsft/harness/packages/cloudhost/internal/images"
	"github.com/xlsft/harness/packages/cloudhost/internal/network"
	"github.com/xlsft/harness/packages/cloudhost/internal/sandbox"
	"github.com/xlsft/harness/packages/cloudhost/internal/software"
	"github.com/xlsft/harness/packages/cloudhost/internal/volume"
)

type Service struct {
	transfers  transferState
	lifetime   context.Context
	watches    map[string]*watcher
	DiskLimits sandbox.DiskLimits
	Root       string
	// Serialize disk, network and runtime state transitions. Status never observes partial provisioning.
	gate chan struct{}
}

func New(root string) *Service {
	return &Service{Root: root, watches: make(map[string]*watcher), DiskLimits: sandbox.DiskLimits{IOPS: DefaultDiskIOPS, BytesPerSecond: DefaultDiskMiBPS << 20}, gate: make(chan struct{}, 1)}
}

var validID = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,62}$`)

func failure(err error) error {
	if err == nil {
		return nil
	}
	var ce *connect.Error
	if errors.As(err, &ce) {
		return ce
	}
	log.Printf("host operation: %v", err)
	return connect.NewError(connect.CodeInternal, errors.New("host operation failed"))
}

func (s *Service) Inspect(ctx context.Context, _ *connect.Request[pb.InspectRequest]) (*connect.Response[pb.InspectResponse], error) {
	r := &pb.InspectResponse{EngineId: "gvisor", SupportsInternetPolicy: true, SupportsPreview: true, SupportsSsh: supportsSSH(), SupportsPodman: true, Vcpu: uint32(runtime.NumCPU()), ImageIds: images.IDs()}
	var mem syscall.Sysinfo_t
	if err := syscall.Sysinfo(&mem); err != nil {
		return nil, failure(err)
	}
	r.RamGib = uint32(mem.Totalram * uint64(mem.Unit) >> 30)
	var disk syscall.Statfs_t
	if err := syscall.Statfs(s.Root, &disk); err != nil {
		return nil, failure(err)
	}
	r.DiskFreeGib = uint32(disk.Bavail * uint64(disk.Bsize) >> 30)
	available := disk.Bavail * uint64(disk.Bsize)
	var rootStat syscall.Stat_t
	if err := syscall.Stat(s.Root, &rootStat); err != nil {
		return nil, failure(err)
	}
	entries, err := os.ReadDir(s.Root)
	if err != nil {
		return nil, failure(err)
	}
	for _, entry := range entries {
		if !entry.IsDir() || !validID.MatchString(entry.Name()) {
			continue
		}
		var stat syscall.Stat_t
		if syscall.Lstat(filepath.Join(s.Root, entry.Name(), "disk.img"), &stat) == nil && stat.Mode&syscall.S_IFMT == syscall.S_IFREG && stat.Dev == rootStat.Dev {
			available += uint64(stat.Blocks) * 512
		}
	}
	r.DiskCapacityGib = uint32(available >> 30)
	for _, bin := range []string{"/usr/local/bin/runsc", "skopeo", "umoci", "ip", "nft", "mount", "umount", "losetup", "mkfs.ext4", "resize2fs", "sync"} {
		if _, err := exec.LookPath(bin); err != nil {
			r.UnavailableReasons = append(r.UnavailableReasons, "missing "+bin)
		}
	}
	if _, err := os.Stat("/dev/loop-control"); err != nil {
		r.UnavailableReasons = append(r.UnavailableReasons, "loop devices unavailable")
	}
	if b, err := os.ReadFile("/proc/sys/net/ipv4/ip_forward"); err != nil || strings.TrimSpace(string(b)) != "1" {
		r.UnavailableReasons = append(r.UnavailableReasons, "IPv4 forwarding disabled")
	}
	b, _ := os.ReadFile("/sys/fs/cgroup/cgroup.controllers")
	for _, c := range []string{"cpu", "memory"} {
		if !slices.Contains(strings.Fields(string(b)), c) {
			r.UnavailableReasons = append(r.UnavailableReasons, "missing cgroup controller "+c)
		}
	}
	return connect.NewResponse(r), nil
}

func (s *Service) with(ctx context.Context, id string, fn func(string) error) error {
	if !validID.MatchString(id) {
		return connect.NewError(connect.CodeInvalidArgument, errors.New("invalid instance ID"))
	}
	select {
	case <-ctx.Done():
		return ctx.Err()
	case s.gate <- struct{}{}:
	}
	defer func() { <-s.gate }()
	if err := ctx.Err(); err != nil {
		return err
	}
	dir := filepath.Join(s.Root, id)
	if err := s.recoverReinstall(ctx, id, dir); err != nil {
		log.Printf("reinstall recovery: %v", err)
		return connect.NewError(connect.CodeUnavailable, errors.New("reinstall recovery pending"))
	}
	if err := instanceInternet(id, dir).recover(ctx); err != nil {
		return failure(err)
	}
	return failure(fn(dir))
}

func stageManifest(path string, next manifest) error {
	b, err := json.Marshal(next)
	if err != nil {
		return err
	}
	return os.WriteFile(path+".tmp", b, 0600)
}

func validateTarget(m *pb.EnsureRequest) error {
	if m == nil || m.Vcpu == 0 || m.RamGib == 0 || m.DiskGib == 0 || !slices.Contains(images.IDs(), m.ImageId) {
		return connect.NewError(connect.CodeInvalidArgument, errors.New("invalid image or limits"))
	}
	if slices.Contains(m.SoftwareIds, "podman") && m.ImageId != "debian-13" {
		return connect.NewError(connect.CodeInvalidArgument, errors.New("Podman requires Debian 13"))
	}
	if err := software.Validate(m.SoftwareIds); err != nil {
		return connect.NewError(connect.CodeInvalidArgument, err)
	}
	return nil
}

func (s *Service) Ensure(ctx context.Context, r *connect.Request[pb.EnsureRequest]) (*connect.Response[pb.EnsureResponse], error) {
	m := r.Msg
	if err := validateTarget(m); err != nil {
		return nil, err
	}
	err := s.with(ctx, m.InstanceId, func(dir string) error {
		return s.ensure(ctx, dir, m)
	})
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&pb.EnsureResponse{}), nil
}

func instanceInternet(id, dir string) internetPolicy {
	return internetPolicy{dir: dir,
		apply: func(ctx context.Context, allow bool) error { return network.SetInternet(ctx, id, allow) },
		stop:  func(ctx context.Context) error { return stop(ctx, id, dir) },
	}
}

// RecoverInternet revokes temporary installation access before serving RPCs.
func (s *Service) RecoverInternet(ctx context.Context) error {
	entries, err := os.ReadDir(s.Root)
	if err != nil {
		return err
	}
	var errs []error
	for _, entry := range entries {
		if entry.IsDir() && validID.MatchString(entry.Name()) {
			if err := instanceInternet(entry.Name(), filepath.Join(s.Root, entry.Name())).recover(ctx); err != nil {
				errs = append(errs, err)
			}
		}
	}
	return errors.Join(errs...)
}

func (s *Service) ensure(ctx context.Context, dir string, m *pb.EnsureRequest) error {
	id := m.InstanceId
	path := filepath.Join(dir, "instance.json")
	data, err := os.ReadFile(path)
	fresh := errors.Is(err, os.ErrNotExist)
	if err != nil && !fresh {
		return err
	}
	var prev manifest
	if !fresh {
		if err = json.Unmarshal(data, &prev); err != nil {
			return err
		}
		if _, err := os.Lstat(filepath.Join(dir, "disk.img")); err != nil {
			return fmt.Errorf("existing disk missing: %w", err)
		}
		if prev.Image != m.ImageId || prev.Disk > m.DiskGib {
			return connect.NewError(connect.CodeFailedPrecondition, errors.New("cannot change image or shrink disk"))
		}
	}
	next := targetManifest(m, prev)
	policy := instanceInternet(id, dir)
	if !fresh && len(m.SoftwareIds) > 0 {
		if err := policy.checkSoftware(prev, next, m.SoftwareIds); err != nil {
			return err
		}
	}
	if err := s.ensureRunning(ctx, dir, m, prev, next, fresh); err != nil {
		return err
	}
	if err := setupWorkspace(ctx, id).provision(ctx, policy, m.SoftwareIds, fresh, next.Offline); err != nil {
		return err
	}
	s.watch(id)
	return nil
}

func (s *Service) ensureRunning(ctx context.Context, dir string, m *pb.EnsureRequest, prev, next manifest, fresh bool) error {
	id := m.InstanceId
	path := filepath.Join(dir, "instance.json")
	info, err := s.Inspect(ctx, nil)
	if err != nil {
		return err
	}
	if len(info.Msg.UnavailableReasons) > 0 {
		return connect.NewError(connect.CodeFailedPrecondition, errors.New(strings.Join(info.Msg.UnavailableReasons, ", ")))
	}
	if m.Vcpu > info.Msg.Vcpu || m.RamGib > info.Msg.RamGib || m.DiskGib-prev.Disk > info.Msg.DiskFreeGib {
		return connect.NewError(connect.CodeResourceExhausted, errors.New("limits exceed host capacity"))
	}
	live, err := sandbox.Running(ctx, id)
	if err != nil {
		return err
	}
	if live && fresh {
		return errors.New("running sandbox without manifest")
	}
	if live {
		s.limitDisk(ctx, id, dir)
		if next != prev {
			if err := stageManifest(path, next); err != nil {
				return err
			}
			defer os.Remove(path + ".tmp")
		}
		commit := func() error {
			if next == prev {
				return nil
			}
			// Never grow a disk before both reversible limits have been verified.
			if next.Disk > prev.Disk {
				if err := volume.Ensure(ctx, dir, next.Disk); err != nil {
					return err
				}
			}
			return os.Rename(path+".tmp", path)
		}
		err := sandbox.Resize(ctx, id, m.Vcpu, m.RamGib, func() error {
			if prev.Offline != next.Offline {
				return instanceInternet(id, dir).change(ctx, !next.Offline, false, commit)
			}
			return commit()
		})
		if errors.Is(err, sandbox.ErrMemoryInUse) {
			return connect.NewError(connect.CodeFailedPrecondition, sandbox.ErrMemoryInUse)
		}
		return err
	}
	if err = volume.Ensure(ctx, dir, m.DiskGib); err != nil {
		return err
	}
	if fresh {
		if err = os.WriteFile(filepath.Join(dir, workspacePending), nil, 0600); err != nil {
			return err
		}
		if err = syncDirectory(dir); err != nil {
			return err
		}
		if err = images.Install(ctx, m.ImageId, filepath.Join(dir, "rootfs")); err != nil {
			return fmt.Errorf("install: %w", err)
		}
	}
	if next != prev {
		if err = stageManifest(path, next); err != nil {
			return err
		}
		if err = os.Rename(path+".tmp", path); err != nil {
			return err
		}
	}
	if err = sandbox.Stop(ctx, id); err != nil {
		return err
	}
	ns, err := network.Ensure(ctx, id, !next.Offline)
	if err != nil {
		return err
	}
	err = sandbox.Start(ctx, id, dir, ns, m.Vcpu, m.RamGib)
	if err == nil {
		s.limitDisk(ctx, id, dir)
	}
	if err == nil && !fresh {
		err = setupWorkspace(ctx, id).restore()
	}
	if err != nil {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
		defer cancel()
		return errors.Join(err, stop(cleanup, id, dir))
	}
	return nil
}

func (s *Service) Status(ctx context.Context, r *connect.Request[pb.StatusRequest]) (*connect.Response[pb.StatusResponse], error) {
	out := &pb.StatusResponse{}
	err := s.with(ctx, r.Msg.InstanceId, func(dir string) error {
		var st syscall.Stat_t
		if err := syscall.Stat(filepath.Join(dir, "disk.img"), &st); errors.Is(err, os.ErrNotExist) {
			return connect.NewError(connect.CodeNotFound, errors.New("instance not found"))
		} else if err != nil {
			return err
		}
		out.DiskUsedBytes = uint64(st.Blocks) * 512
		data, err := os.ReadFile(filepath.Join(dir, "instance.json"))
		if errors.Is(err, os.ErrNotExist) {
			return connect.NewError(connect.CodeNotFound, errors.New("instance not initialized"))
		}
		if err != nil {
			return err
		}
		var cfg manifest
		if err = json.Unmarshal(data, &cfg); err != nil {
			return err
		}
		out.Vcpu = cfg.CPU
		out.RamGib = cfg.RAM
		out.DiskGib = cfg.Disk
		allowInternet := !cfg.Offline
		out.AllowInternet = &allowInternet
		out.Running, err = sandbox.Running(ctx, r.Msg.InstanceId)
		if err == nil && out.Running {
			out.CpuUsageUsec, out.RamBytes = sandbox.Usage(r.Msg.InstanceId)
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(out), nil
}

func stop(ctx context.Context, id, dir string) error {
	if _, err := os.Stat(dir); errors.Is(err, os.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	if err := sandbox.Stop(ctx, id); err != nil {
		return err
	}
	return errors.Join(network.Remove(ctx, id), volume.Unmount(ctx, dir))
}

func (s *Service) Stop(ctx context.Context, r *connect.Request[pb.StopRequest]) (*connect.Response[pb.StopResponse], error) {
	id := r.Msg.InstanceId
	if err := s.with(ctx, id, func(dir string) error {
		if _, err := os.Stat(dir); errors.Is(err, os.ErrNotExist) {
			return nil
		} else if err != nil {
			return err
		}
		running, err := sandbox.Running(ctx, id)
		if err != nil {
			return err
		}
		return setupWorkspace(ctx, id).stop(running, func() error { s.unwatch(id); return stop(ctx, id, dir) })
	}); err != nil {
		return nil, err
	}
	return connect.NewResponse(&pb.StopResponse{}), nil
}

func (s *Service) Delete(ctx context.Context, r *connect.Request[pb.DeleteRequest]) (*connect.Response[pb.DeleteResponse], error) {
	id := r.Msg.InstanceId
	transfer := r.Msg.TransferId
	if transfer != nil && *transfer == "" {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("empty transfer ID"))
	}
	s.cancelTransfer(id, transfer)
	err := s.with(ctx, id, func(dir string) error {
		s.cancelTransfer(id, transfer)
		if transfer != nil {
			if _, err := os.Lstat(dir); errors.Is(err, os.ErrNotExist) {
				return nil
			} else if err != nil {
				return err
			}
			receipt, err := os.ReadFile(filepath.Join(dir, "transfer.id"))
			if err != nil && !errors.Is(err, os.ErrNotExist) {
				return err
			}
			if string(receipt) != *transfer {
				return connect.NewError(connect.CodeFailedPrecondition, errors.New("disk belongs to a different operation"))
			}
		}
		s.unwatch(id)
		if err := stop(ctx, id, dir); err != nil {
			return err
		}
		if err := discard(dir); err != nil {
			return err
		}
		for _, suffix := range []string{".reinstall", ".reinstall.tmp"} {
			if err := os.Remove(dir + suffix); err != nil && !errors.Is(err, os.ErrNotExist) {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&pb.DeleteResponse{}), nil
}

package host

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"time"

	"connectrpc.com/connect"
)

type manifest struct {
	Image          string
	CPU, RAM, Disk uint32
	Offline        bool `json:",omitempty"`
}

const workspacePending = "workspace.pending"

func discard(dir string) error {
	// Never recurse into a mount if cleanup failed.
	for _, name := range []string{pendingInternet, bootstrapReceipt, workspacePending, "rootfs", "config.json", "instance.json.tmp", "instance.json", "disk.img", "disk.img.new", "transfer.id", ""} {
		if err := os.Remove(filepath.Join(dir, name)); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}

	return nil
}

func syncDirectory(dir string) error {
	f, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer f.Close()
	return f.Sync()
}

// The journal stays outside both disk directories. Before commit, the old
// disk is authoritative. After commit, a retry can only finish cleanup.
type journal struct {
	Pending string
	Restart bool
	Results map[string]receipt
}

type receipt struct {
	Target  [32]byte
	Success bool
}

func readJournal(dir string) (journal, error) {
	var j journal
	data, err := os.ReadFile(dir + ".reinstall")
	if errors.Is(err, os.ErrNotExist) {
		return journal{Results: make(map[string]receipt)}, nil
	}
	if err != nil {
		return j, err
	}
	if err = json.Unmarshal(data, &j); err != nil {
		return j, err
	}
	if j.Results == nil {
		return j, errors.New("invalid reinstall journal")
	}
	return j, nil
}

func (j journal) save(dir string) error {
	path := dir + ".reinstall"
	tmp := path + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0600)
	if err != nil {
		return err
	}
	defer os.Remove(tmp)
	if err = errors.Join(json.NewEncoder(f).Encode(j), f.Sync(), f.Close()); err != nil {
		return err
	}
	if err = os.Rename(tmp, path); err != nil {
		return err
	}
	return syncDirectory(filepath.Dir(dir))
}

func (j journal) replay(op string, target [32]byte) (bool, error) {
	previous, ok := j.Results[op]
	if !ok {
		return false, nil
	}
	if previous.Target != target {
		return true, connect.NewError(connect.CodeAborted, errors.New("reinstall operation ID reused with a different target"))
	}
	if !previous.Success {
		return true, connect.NewError(connect.CodeFailedPrecondition, errors.New("previous reinstall failed"))
	}
	return true, nil
}

type replacement struct {
	dir     string
	stop    func(context.Context) error
	restart func(context.Context) error
}

func loadManifest(dir string) (manifest, error) {
	var prev manifest
	b, err := os.ReadFile(filepath.Join(dir, "instance.json"))
	if err != nil {
		return prev, err
	}
	if err = json.Unmarshal(b, &prev); err != nil {
		return prev, err
	}
	info, err := os.Lstat(filepath.Join(dir, "disk.img"))
	if err != nil {
		return prev, err
	}
	if !info.Mode().IsRegular() {
		return prev, errors.New("invalid instance disk")
	}
	return prev, nil
}

func (r replacement) recover(ctx context.Context) error {
	j, err := readJournal(r.dir)
	if err != nil {
		return err
	}
	backup := r.dir + ".previous"
	_, err = os.Lstat(backup)
	exists := err == nil
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if j.Pending == "" {
		if !exists {
			return nil
		}
		if len(j.Results) == 0 {
			return errors.New("orphaned reinstall backup")
		}
		if _, err = loadManifest(r.dir); err != nil {
			return err
		}
		return discard(backup)
	}
	if exists {
		if _, err = loadManifest(backup); err != nil {
			return err
		}
		if err = r.stop(ctx); err != nil {
			return err
		}
		if err = discard(r.dir); err != nil {
			return err
		}
		if err = os.Rename(backup, r.dir); err != nil {
			return err
		}
		if err = syncDirectory(filepath.Dir(r.dir)); err != nil {
			return err
		}
	}
	if _, err = loadManifest(r.dir); err != nil {
		return err
	}
	if j.Restart {
		if err = r.restart(ctx); err != nil {
			return err
		}
	}
	j.Pending = ""
	j.Restart = false
	return j.save(r.dir)
}

func (r replacement) replace(ctx context.Context, j journal, op string, digest [32]byte, running bool, install func() error) (err error) {
	j.Pending = op
	j.Restart = running
	j.Results[op] = receipt{Target: digest}
	if err = j.save(r.dir); err != nil {
		return err
	}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Minute)
		defer cancel()
		if recoveryErr := r.recover(cleanup); recoveryErr != nil {
			// A failure after the commit must not make Harness revert its
			// database to a volume that has already been retired.
			err = connect.NewError(connect.CodeUnavailable, errors.New("reinstall recovery pending"))
		}
	}()
	if err = r.stop(ctx); err != nil {
		return err
	}
	if err = os.Rename(r.dir, r.dir+".previous"); err != nil {
		return err
	}
	if err = syncDirectory(filepath.Dir(r.dir)); err != nil {
		return err
	}
	if err = install(); err != nil {
		return err
	}
	if err = syncDirectory(r.dir); err != nil {
		return err
	}
	j.Pending = ""
	j.Restart = false
	j.Results[op] = receipt{Target: digest, Success: true}
	if err := j.save(r.dir); err != nil {
		// A directory fsync error can leave either journal visible. Replay
		// the same operation ID to discover which version actually won.
		return connect.NewError(connect.CodeUnavailable, errors.New("reinstall commit needs verification"))
	}
	return nil
}

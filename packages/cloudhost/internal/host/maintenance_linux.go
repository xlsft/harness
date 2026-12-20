package host

import (
	"context"
	"log"
	"os"
	"path/filepath"
	"time"

	"github.com/xlsft/harness/packages/cloudhost/internal/sandbox"
	"github.com/xlsft/harness/packages/cloudhost/internal/volume"
)

const (
	DefaultDiskIOPS     = 500
	DefaultDiskMiBPS    = 100
	DefaultTrimInterval = 15 * time.Minute
)

// Apply after runsc creates the cgroup and before starting guest workloads.
// The loop number can change after every mount, including disk replacement.
func (s *Service) limitDisk(ctx context.Context, id, dir string) {
	err := volume.WithLoop(ctx, dir, func(minor uint32) error {
		return sandbox.LimitDisk(id, minor, s.DiskLimits)
	})
	if err != nil {
		log.Printf("WARNING: disk I/O limits not verified for %s: %v", id, err)
	}
}

// TrimDisks visits one disk at a time and yields the lifecycle gate between guests.
func (s *Service) TrimDisks(ctx context.Context, interval time.Duration) {
	tick := time.NewTicker(interval)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			s.eachDisk(ctx, func(id, dir string) {
				if err := volume.Trim(ctx, dir); err != nil {
					log.Printf("WARNING: trim %s: %v", id, err)
				}
			})
		}
	}
}

func (s *Service) eachDisk(ctx context.Context, visit func(string, string)) {
	entries, err := os.ReadDir(s.Root)
	if err != nil {
		log.Printf("WARNING: listing instance disks: %v", err)
		return
	}
	for _, entry := range entries {
		id := entry.Name()
		if !entry.IsDir() || !validID.MatchString(id) {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case s.gate <- struct{}{}:
		}
		if ctx.Err() == nil {
			visit(id, filepath.Join(s.Root, id))
		}
		<-s.gate
	}
}

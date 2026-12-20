package host

import (
	"context"
	"errors"
	"log"
	"maps"
	"os"
	"time"

	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"github.com/xlsft/harness/packages/cloudhost/internal/sandbox"
)

type watcher struct {
	ctx    context.Context
	cancel context.CancelFunc
	retry  restartPolicy
}

// StartSupervision adopts live guests across service upgrades before RPCs start.
func (s *Service) StartSupervision(ctx context.Context) {
	s.lifetime = ctx
	probe, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	live, err := sandbox.RunningSet(probe)
	if err != nil {
		log.Printf("WARNING: adopting running instances: %v", err)
	} else {
		s.eachDisk(ctx, func(id, dir string) {
			if live[id] {
				s.limitDisk(ctx, id, dir)
				s.watch(id)
			}
		})
	}
	go s.supervise(ctx, err != nil)
}

// Only instances observed running or successfully provisioned are watched.
// A disk left behind by a transfer or an intentional stop is not desired state.
func (s *Service) watch(id string) {
	if s.lifetime == nil {
		return
	}
	if err := sandbox.ProtectMemory(id); err != nil {
		log.Printf("WARNING: memory.high for %s: %v", id, err)
	}
	if s.watches[id] != nil {
		return
	}
	ctx, cancel := context.WithCancel(s.lifetime)
	s.watches[id] = &watcher{ctx: ctx, cancel: cancel}
	go protect(ctx, id)
}

// Called under the lifecycle gate before an intentional shutdown.
func (s *Service) unwatch(id string) {
	if w := s.watches[id]; w != nil {
		w.cancel()
		delete(s.watches, id)
	}
}

type restartPolicy struct {
	next  time.Time
	delay time.Duration
}

func (p *restartPolicy) allow(now time.Time) bool {
	if now.Before(p.next) {
		return false
	}
	if now.Sub(p.next) > time.Minute {
		p.delay = 0
	}
	p.delay = min(max(2*p.delay, time.Second), time.Minute)
	p.next = now.Add(p.delay)
	return true
}

func protect(ctx context.Context, id string) {
	tick := time.NewTicker(25 * time.Millisecond)
	defer tick.Stop()
	var relief time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-tick.C:
			if now.After(relief) {
				pid, err := sandbox.RelievePressure(ctx, id)
				if err != nil && !errors.Is(err, os.ErrNotExist) && ctx.Err() == nil {
					log.Printf("memory protection %s: %v", id, err)
					relief = time.Now().Add(time.Second)
				} else if pid > 1 {
					log.Printf("critical memory pressure %s: killed guest PID %d", id, pid)
					relief = time.Now().Add(time.Second)
				}
			}
		}
	}
}

// Snapshot the watches under the lifecycle gate, then release it before
// querying runsc. Each cancelled context fences its previous incarnation.
func (s *Service) supervise(ctx context.Context, retryAdoption bool) {
	tick := time.NewTicker(2 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		select {
		case <-ctx.Done():
			return
		case s.gate <- struct{}{}:
		}
		watches := maps.Clone(s.watches)
		<-s.gate
		if len(watches) == 0 && !retryAdoption {
			continue
		}
		probe, cancel := context.WithTimeout(ctx, 3*time.Second)
		live, err := sandbox.RunningSet(probe)
		cancel()
		if err != nil {
			continue
		}
		if retryAdoption {
			s.eachDisk(ctx, func(id, dir string) {
				if live[id] && s.watches[id] == nil {
					// Confirm under the gate in case of a Stop after the bulk query.
					if running, err := sandbox.Running(ctx, id); err == nil && running {
						s.limitDisk(ctx, id, dir)
						s.watch(id)
					}
				}
			})
			retryAdoption = false
		}
		for id, w := range watches {
			if live[id] || w.ctx.Err() != nil || !w.retry.allow(time.Now()) {
				continue
			}
			if err := s.restart(w.ctx, id); err != nil && w.ctx.Err() == nil {
				log.Printf("restart %s: %v", id, err)
			}
		}
	}
}

func (s *Service) restart(ctx context.Context, id string) error {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	return s.with(ctx, id, func(dir string) error {
		// Stop or Delete may have won the gate while the runtime was queried.
		if err := ctx.Err(); err != nil {
			return err
		}
		live, err := sandbox.Running(ctx, id)
		if err != nil || live {
			return err
		}
		cfg, err := loadManifest(dir)
		if err != nil {
			return err
		}
		target := &pb.EnsureRequest{InstanceId: id, ImageId: cfg.Image, Vcpu: cfg.CPU, RamGib: cfg.RAM, DiskGib: cfg.Disk}
		if err := validateTarget(target); err != nil {
			return err
		}
		if err := s.ensure(ctx, dir, target); err != nil {
			return err
		}
		log.Printf("restarted %s after unexpected sandbox exit", id)
		return nil
	})
}

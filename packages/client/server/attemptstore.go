package server

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	"github.com/xlsft/harness/packages/client/config"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	"github.com/xlsft/harness/packages/client/worktree"
)

const (
	pendingAttempt    = agentv1.AttemptState_ATTEMPT_STATE_PENDING
	runningAttempt    = agentv1.AttemptState_ATTEMPT_STATE_RUNNING
	failedAttempt     = agentv1.AttemptState_ATTEMPT_STATE_FAILED
	discardingAttempt = agentv1.AttemptState_ATTEMPT_STATE_DISCARDING
	discardedAttempt  = agentv1.AttemptState_ATTEMPT_STATE_DISCARDED
)

type attemptStore struct {
	mu      sync.Mutex
	groups  map[string]*agentv1.AttemptGroup
	changed map[string]chan struct{}
}

func attemptPath(id string) string { return filepath.Join(config.Home(), "attempts", id+".json") }

// Groups are immutable once published. A closed channel wakes every reader without blocking writers.
func (s *attemptStore) save(g *agentv1.AttemptGroup) error {
	path := attemptPath(g.Id)
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	g.UpdatedAt = nowRFC()
	data, err := protojson.Marshal(g)
	if err != nil {
		return err
	}
	if err = os.WriteFile(path+".tmp", data, 0600); err != nil {
		return err
	}
	if err = os.Rename(path+".tmp", path); err != nil {
		return err
	}
	if s.groups == nil {
		s.groups = make(map[string]*agentv1.AttemptGroup)
		s.changed = make(map[string]chan struct{})
	}
	if ch := s.changed[g.Id]; ch != nil {
		close(ch)
	}
	s.changed[g.Id] = make(chan struct{})
	s.groups[g.Id] = g
	return nil
}

func (s *attemptStore) load(id string) (*agentv1.AttemptGroup, error) {
	if g := s.groups[id]; g != nil {
		return g, nil
	}
	key, ok := strings.CutPrefix(id, "atg_")
	parsed, err := uuid.Parse(key)
	if !ok || err != nil || parsed.String() != key {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("invalid attempt group"))
	}
	data, err := os.ReadFile(attemptPath(id))
	if errors.Is(err, os.ErrNotExist) {
		return nil, connect.NewError(connect.CodeNotFound, errors.New("attempt group not found on this machine"))
	}
	if err != nil {
		return nil, err
	}
	g := new(agentv1.AttemptGroup)
	if err := protojson.Unmarshal(data, g); err != nil {
		return nil, err
	}
	if g.Id != id {
		return nil, errors.New("attempt group identity mismatch")
	}
	for i, a := range g.Attempts {
		if a == nil || int(a.Index) != i {
			return nil, errors.New("invalid attempt index")
		}
		switch a.State {
		case pendingAttempt, runningAttempt, discardingAttempt:
			a.State = failedAttempt
			a.Error = "Interrupted by client restart"
		}
	}
	return g, s.save(g)
}

func (s *attemptStore) update(id string, change func(*agentv1.AttemptGroup) error) (*agentv1.AttemptGroup, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	current, err := s.load(id)
	if err != nil {
		return nil, err
	}
	g := proto.Clone(current).(*agentv1.AttemptGroup)
	if err := change(g); err != nil {
		return nil, err
	}
	return g, s.save(g)
}

func (s *Server) startAttempts(ctx context.Context, g *agentv1.AttemptGroup) (*agentv1.AttemptGroup, error) {
	if _, err := worktree.Find(ctx, g.Cwd); err != nil {
		return nil, errors.New("each attempt needs a worktree in a git repository")
	}
	prefs, err := s.GetUserPreferences(ctx, connect.NewRequest(&agentv1.GetUserPreferencesRequest{}))
	if err != nil {
		return nil, err
	}
	p := prefs.Msg.GetPreferences()
	policy := s.Base.ModePolicy.Managed()
	count := int32(len(g.Prompts))
	if count < 2 || count > 5 || policy.MaxAttempts > 0 && count > policy.MaxAttempts {
		return nil, errors.New("attempt count exceeds the allowed range")
	}
	g.Parallel = count
	for _, limit := range []int32{p.GetBestOfNParallel(), policy.MaxParallelAttempts} {
		if limit > 0 && limit < g.Parallel {
			g.Parallel = limit
		}
	}
	g.BudgetUsd = p.GetBestOfNBudgetUsd()
	if limit := policy.AttemptBudgetUSD; limit > 0 && (g.BudgetUsd == 0 || limit < g.BudgetUsd) {
		g.BudgetUsd = limit
	}
	g.Id = "atg_" + uuid.NewString()
	g.CreatedAt = nowRFC()
	g.KeptIndex = -1
	for i := range g.Prompts {
		g.Attempts = append(g.Attempts, &agentv1.Attempt{Index: int32(i), State: pendingAttempt, UpdatedAt: g.CreatedAt})
	}
	s.attempts.mu.Lock()
	err = s.attempts.save(g)
	s.attempts.mu.Unlock()
	if err != nil {
		return nil, err
	}
	s.runLocalGroup(g)
	return g, nil
}

func (s *Server) reportAttempt(id string, index int32, report *agentv1.Attempt) {
	_, err := s.attempts.update(id, func(g *agentv1.AttemptGroup) error {
		if index < 0 || int(index) >= len(g.Attempts) {
			return errors.New("unknown attempt")
		}
		a := g.Attempts[index]
		if a.State == discardingAttempt || a.State == discardedAttempt || a.SessionId != "" && report.SessionId != "" && a.SessionId != report.SessionId {
			return errors.New("stale attempt update")
		}
		a.State, a.Error, a.UpdatedAt = report.State, report.Error, nowRFC()
		if report.SessionId != "" {
			a.SessionId = report.SessionId
		}
		if report.Branch != "" {
			a.Branch = report.Branch
		}
		if report.Check != nil {
			a.Check = report.Check
		}
		return nil
	})
	if err != nil {
		s.log().Warn("recording local attempt failed", "group", id, "err", err)
	}
}

// WatchAttemptGroup streams the current local comparison and subsequent changes.
func (s *Server) WatchAttemptGroup(ctx context.Context, req *connect.Request[agentv1.WatchAttemptGroupRequest], out *connect.ServerStream[agentv1.WatchAttemptGroupResponse]) error {
	if !localPeer(req.Peer().Addr) {
		return connect.NewError(connect.CodePermissionDenied, errors.New("local client only"))
	}
	for {
		s.attempts.mu.Lock()
		g, err := s.attempts.load(req.Msg.Id)
		changed := s.attempts.changed[req.Msg.Id]
		s.attempts.mu.Unlock()
		if err != nil {
			return err
		}
		if err := out.Send(&agentv1.WatchAttemptGroupResponse{Group: g}); err != nil {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-s.ctx.Done():
			return nil
		case <-changed:
		}
	}
}

// KeepAttempt records the selected worktree without deleting any other work.
func (s *Server) KeepAttempt(_ context.Context, req *connect.Request[agentv1.KeepAttemptRequest]) (*connect.Response[agentv1.KeepAttemptResponse], error) {
	if !localPeer(req.Peer().Addr) {
		return nil, connect.NewError(connect.CodePermissionDenied, errors.New("local client only"))
	}
	g, err := s.attempts.update(req.Msg.GroupId, func(g *agentv1.AttemptGroup) error {
		i := req.Msg.Index
		if i < 0 || int(i) >= len(g.Attempts) || g.Attempts[i].SessionId == "" || g.Attempts[i].State == discardedAttempt {
			return connect.NewError(connect.CodeInvalidArgument, errors.New("select an existing attempt"))
		}
		for _, a := range g.Attempts {
			if a.State == discardingAttempt {
				return connect.NewError(connect.CodeFailedPrecondition, errors.New("removal in progress"))
			}
			a.Kept = a.Index == i
		}
		g.KeptIndex = i
		return nil
	})
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&agentv1.KeepAttemptResponse{Group: g}), nil
}

// DiscardAttempts removes completed worktrees other than the selection.
func (s *Server) DiscardAttempts(ctx context.Context, req *connect.Request[agentv1.DiscardAttemptsRequest]) (*connect.Response[agentv1.DiscardAttemptsResponse], error) {
	if !localPeer(req.Peer().Addr) {
		return nil, connect.NewError(connect.CodePermissionDenied, errors.New("local client only"))
	}
	g, err := s.attempts.update(req.Msg.GroupId, func(g *agentv1.AttemptGroup) error {
		if g.KeptIndex < 0 || int(g.KeptIndex) >= len(g.Attempts) || !g.Attempts[g.KeptIndex].Kept {
			return connect.NewError(connect.CodeFailedPrecondition, errors.New("keep one attempt first"))
		}
		for _, a := range g.Attempts {
			if a.Kept || a.State == discardedAttempt {
				continue
			}
			if a.State == pendingAttempt || a.State == runningAttempt || a.State == discardingAttempt {
				return connect.NewError(connect.CodeFailedPrecondition, errors.New("wait for attempts to finish"))
			}
			a.State = discardingAttempt
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	var problems []error
	for _, a := range g.Attempts {
		if a.State != discardingAttempt {
			continue
		}
		failure := s.discardLocalAttempt(ctx, g, a)
		if failure != nil {
			problems = append(problems, fmt.Errorf("attempt %d: %w", a.Index+1, failure))
		}
		next, err := s.attempts.update(g.Id, func(snapshot *agentv1.AttemptGroup) error {
			item := snapshot.Attempts[a.Index]
			item.State, item.Error, item.UpdatedAt = discardedAttempt, "", nowRFC()
			if failure != nil {
				item.State, item.Error = failedAttempt, failure.Error()
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
		g = next
	}
	if len(problems) > 0 {
		return nil, connect.NewError(connect.CodeFailedPrecondition, errors.Join(problems...))
	}
	return connect.NewResponse(&agentv1.DiscardAttemptsResponse{Group: g}), nil
}

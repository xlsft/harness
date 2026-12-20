package server

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"connectrpc.com/connect"

	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	"github.com/xlsft/harness/packages/client/llm"
	"github.com/xlsft/harness/packages/client/pbconv"
	"github.com/xlsft/harness/packages/client/worktree"
)

// localAttemptPoll is how often a running local attempt is looked at to see whether its turn ended.
const localAttemptPoll = 500 * time.Millisecond

// localAttemptBranch is the branch of a local attempt: always under harness/, which is what discarding may delete.
func localAttemptBranch(groupID string, index int32) string {
	return fmt.Sprintf("harness/attempt-%s-%d", groupID, index+1)
}

// runLocalGroup runs the attempts of a local group in the background, at most group.parallel at once.
func (s *Server) runLocalGroup(g *agentv1.AttemptGroup) {
	parallel := int(g.GetParallel())
	if parallel <= 0 {
		parallel = len(g.GetAttempts())
	}
	slots := make(chan struct{}, parallel)
	go func() {
		for _, a := range g.GetAttempts() {
			if a.GetState() != agentv1.AttemptState_ATTEMPT_STATE_PENDING {
				continue
			}
			select {
			case slots <- struct{}{}:
			case <-s.ctx.Done():
				return
			}
			go func(index int32) {
				defer func() { <-slots }()
				s.runLocalAttempt(g, index)
			}(a.GetIndex())
		}
	}()
}

func localAttemptPrompt(g *agentv1.AttemptGroup, index int32) string {
	if int(index) >= 0 && int(index) < len(g.GetPrompts()) && strings.TrimSpace(g.GetPrompts()[index]) != "" {
		return g.GetPrompts()[index]
	}
	return g.GetPrompt()
}

// runLocalAttempt makes the attempt's worktree and session, sends the prompt, and returns when the first turn ended.
func (s *Server) runLocalAttempt(g *agentv1.AttemptGroup, index int32) {
	ctx := s.ctx
	report := func(a *agentv1.Attempt) { s.reportAttempt(g.Id, index, a) }
	branch := localAttemptBranch(g.GetId(), index)
	spec := AttemptSpec{GroupID: g.GetId(), Index: index, Count: int32(len(g.GetAttempts())), TestCommand: g.GetTestCommand(), BudgetUSD: g.GetBudgetUsd()}
	create := &agentv1.CreateSessionRequest{Cwd: g.GetCwd(), Model: g.GetModel(), Effort: g.GetEffort(), PermissionMode: g.GetPermissionMode(),
		Worktree: &agentv1.WorktreeOptions{Name: strings.TrimPrefix(branch, worktree.BranchPrefix), Branch: branch, BaseRef: g.GetBaseRef()}}
	res, err := s.CreateSession(WithAttempt(ctx, spec), connect.NewRequest(create))
	if err != nil {
		report(&agentv1.Attempt{State: agentv1.AttemptState_ATTEMPT_STATE_FAILED, Error: connectMessage(err)})
		return
	}
	info := res.Msg.GetSession()
	id := info.GetId()
	title := g.GetTitle()
	if title == "" {
		title = strings.SplitN(strings.TrimSpace(localAttemptPrompt(g, index)), "\n", 2)[0]
	}
	if len(title) > 180 {
		title = title[:180]
	}
	title = fmt.Sprintf("%s (%d/%d)", title, index+1, len(g.GetAttempts()))
	if _, err := s.UpdateSession(ctx, connect.NewRequest(&agentv1.UpdateSessionRequest{SessionId: id, Title: &title})); err != nil {
		s.log().Debug("naming an attempt failed", "session", id, "err", err)
	}
	report(&agentv1.Attempt{State: agentv1.AttemptState_ATTEMPT_STATE_RUNNING, SessionId: id, Branch: info.GetWorktree().GetBranch()})
	if _, err := s.SendUserMessage(ctx, connect.NewRequest(&agentv1.SendUserMessageRequest{SessionId: id, Uuid: "attempt-" + g.GetId() + "-" + fmt.Sprint(index),
		Content: pbconv.Blocks([]llm.ContentBlock{llm.TextBlock(localAttemptPrompt(g, index))})})); err != nil {
		report(&agentv1.Attempt{State: agentv1.AttemptState_ATTEMPT_STATE_FAILED, Error: connectMessage(err)})
		return
	}
	// The place is taken until the first turn ends; the session reports itself then (afterAttemptTurn).
	time.Sleep(localAttemptPoll)
	for ctx.Err() == nil {
		s.mu.Lock()
		ls := s.live[id]
		s.mu.Unlock()
		if ls == nil || (!ls.driver.Busy() && ls.info().GetStatus() != agentv1.SessionStatus_SESSION_STATUS_WORKING) {
			return
		}
		time.Sleep(localAttemptPoll)
	}
}

// discardLocalAttempt closes the attempt's session and removes its worktree and branch. Only a branch of a local attempt goes.
func (s *Server) discardLocalAttempt(ctx context.Context, g *agentv1.AttemptGroup, a *agentv1.Attempt) error {
	branch := localAttemptBranch(g.GetId(), a.GetIndex())
	if a.SessionId == "" && a.Branch == "" {
		return nil
	}
	if a.Branch != branch || a.SessionId == "" {
		return fmt.Errorf("cannot verify the original attempt branch")
	}
	repo, err := worktree.Find(ctx, g.GetCwd())
	if err != nil {
		return err
	}
	path := filepath.Join(repo.Main, worktree.Dir, strings.TrimPrefix(branch, worktree.BranchPrefix))
	if _, err := os.Lstat(path); os.IsNotExist(err) && !worktree.BranchExists(ctx, repo.Main, branch) {
		return nil
	} else if err != nil {
		return err
	}
	checkout, err := worktree.Find(ctx, path)
	if err != nil || checkout.Main != repo.Main || checkout.Toplevel != path || worktree.CurrentBranch(ctx, path) != branch {
		return fmt.Errorf("the attempt checkout or branch changed")
	}
	if ls := s.liveSession(a.SessionId); ls != nil {
		spec := ls.attemptOf()
		if spec == nil || spec.GroupID != g.Id || spec.Index != a.Index || ls.driver.Busy() {
			return fmt.Errorf("the session changed or is busy")
		}
		s.closeLive(a.SessionId, "discarded")
	}
	return worktree.Remove(ctx, worktree.Removal{RepositoryPath: repo.Main, Path: path, Force: true, Branch: branch})
}

// attemptGit runs a git command of the user's own checkout that needs no credentials: their identity and their configuration,
// without hooks.
func attemptGit(ctx context.Context, dir string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	full := append([]string{"-c", "core.hooksPath=" + os.DevNull, "-c", "core.fsmonitor=false"}, args...)
	cmd := exec.CommandContext(ctx, "git", full...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "LC_ALL=C", "GIT_OPTIONAL_LOCKS=0")
	var stderr strings.Builder
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		msg := strings.TrimSpace(stderr.String())
		if i := strings.IndexByte(msg, '\n'); i > 0 {
			msg = msg[:i]
		}
		if msg == "" {
			msg = err.Error()
		}
		return string(out), fmt.Errorf("git %s: %s", args[0], msg)
	}
	return string(out), nil
}

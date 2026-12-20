package server

import (
	"os"
	"strings"
	"testing"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	"github.com/xlsft/harness/packages/client/internal/gittest"
	"github.com/xlsft/harness/packages/client/worktree"
)

func TestAttemptStoreRestartAndSelection(t *testing.T) {
	t.Setenv("HARNESS_HOME", t.TempDir())
	s := new(Server)
	id := "atg_" + uuid.NewString()
	if _, err := s.attempts.load("atg_../../other"); connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatal(err)
	}
	g := &agentv1.AttemptGroup{Id: id, KeptIndex: -1, Attempts: []*agentv1.Attempt{{SessionId: "one", State: agentv1.AttemptState_ATTEMPT_STATE_IDLE}, {Index: 1, State: runningAttempt}}}
	if err := s.attempts.save(g); err != nil {
		t.Fatal(err)
	}
	wake := s.attempts.changed[id]
	discard := connect.NewRequest(&agentv1.DiscardAttemptsRequest{GroupId: id})
	if _, err := s.DiscardAttempts(t.Context(), discard); connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatal(err)
	}
	if _, err := s.KeepAttempt(t.Context(), connect.NewRequest(&agentv1.KeepAttemptRequest{GroupId: id, Index: 0})); err != nil {
		t.Fatal(err)
	}
	select {
	case <-wake:
	default:
		t.Fatal("watcher not notified")
	}
	if g.Attempts[0].Kept {
		t.Fatal("original snapshot changed")
	}
	if _, err := s.DiscardAttempts(t.Context(), discard); connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatal(err)
	}
	restarted := new(Server)
	loaded, err := restarted.attempts.load(id)
	if err != nil || loaded.KeptIndex != 0 || !loaded.Attempts[0].Kept || loaded.Attempts[1].State != failedAttempt {
		t.Fatalf("restart: %v %v", loaded, err)
	}
	res, err := restarted.DiscardAttempts(t.Context(), discard)
	if err != nil || res.Msg.Group.Attempts[1].State != discardedAttempt || !res.Msg.Group.Attempts[0].Kept {
		t.Fatalf("discard: %v %v", res, err)
	}
}

func TestDiscardVerifiesAttemptBranch(t *testing.T) {
	repo := gittest.Init(t)
	g := &agentv1.AttemptGroup{Id: "atg_" + uuid.NewString(), Cwd: repo}
	branch := localAttemptBranch(g.Id, 0)
	a := &agentv1.Attempt{Branch: branch, SessionId: "one"}
	wt, err := worktree.Create(t.Context(), repo, worktree.Options{Name: strings.TrimPrefix(branch, worktree.BranchPrefix), Branch: branch})
	if err != nil {
		t.Fatal(err)
	}
	s := new(Server)
	gittest.Run(t, wt.Path, "switch", "-c", "unrelated")
	if err := s.discardLocalAttempt(t.Context(), g, a); err == nil {
		t.Fatal("unexpected removal")
	}
	gittest.Run(t, wt.Path, "switch", branch)
	if err := s.discardLocalAttempt(t.Context(), g, a); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(wt.Path); !os.IsNotExist(err) || worktree.BranchExists(t.Context(), repo, branch) || !worktree.BranchExists(t.Context(), repo, "unrelated") {
		t.Fatal("wrong worktree or branch removed")
	}
}

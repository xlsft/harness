package server_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	fg "github.com/xlsft/harness/packages/client/internal/fakegateway"
	"github.com/xlsft/harness/packages/client/internal/gittest"
	"github.com/xlsft/harness/packages/client/permissions"
	"github.com/xlsft/harness/packages/client/server"
)

func TestAttemptRunsItsTestCommand(t *testing.T) {
	repo := gittest.Init(t)
	var srv *server.Server
	h := startHarnessSrv(t, fg.Sequence(say("done")), nil, nil, func(s *server.Server) { srv = s })
	res, err := srv.CreateSession(server.WithAttempt(h.ctx, server.AttemptSpec{GroupID: "atg_1", Index: 1, Count: 3, TestCommand: "cat README.md; exit 3"}),
		connect.NewRequest(&agentv1.CreateSessionRequest{Cwd: repo}))
	if err != nil {
		t.Fatal(err)
	}
	info := res.Msg.GetSession()
	if a := info.GetAttempt(); a.GetGroupId() != "atg_1" || a.GetIndex() != 1 || a.GetCount() != 3 {
		t.Fatalf("attempt = %v", a)
	}
	ch := h.subscribe(info.GetId())
	h.send(info.GetId(), "go")
	var check *agentv1.AttemptCheck
	h.until(ch, func(ev *agentv1.SessionEvent) bool {
		check = ev.GetAttemptChecked()
		return check != nil
	})
	if check.GetExitCode() != 3 || !strings.Contains(check.GetOutput(), "hello") || check.GetHead() == "" || check.GetRefused() {
		t.Fatalf("check = %v", check)
	}
}

func TestLocalCommandsRejectRelayOrigin(t *testing.T) {
	var srv *server.Server
	h := startHarnessSrv(t, fg.Sequence(), nil, nil, func(s *server.Server) { srv = s })
	id, ch := h.create(&agentv1.CreateSessionRequest{})
	for _, cmd := range []string{"/bestof fix", "/delegate fix"} {
		_, err := srv.SendUserMessage(server.WithRemoteOrigin(h.ctx), connect.NewRequest(&agentv1.SendUserMessageRequest{SessionId: id, Content: text(cmd)}))
		if err != nil {
			t.Fatal(err)
		}
		if result := h.result(ch); !result.IsError || !strings.Contains(result.Text, "local client") {
			t.Fatalf("%s: %v", cmd, result)
		}
	}
}

func TestBestOfLocalAgentLifecycle(t *testing.T) {
	repo := gittest.Init(t)
	h := startHarnessSrv(t, fg.Sequence(say(`{"count":2,"prompts":["try one","try two"]}`), say("first"), say("second")), nil, trusted(), func(s *server.Server) {
		s.Base.ModePolicy = permissions.NewModePolicy()
		s.Base.ModePolicy.SetManaged(permissions.ManagedPolicy{MaxAttempts: 2, MaxParallelAttempts: 1, AttemptBudgetUSD: 2.5})
	})
	id, ch := h.create(&agentv1.CreateSessionRequest{Cwd: repo})
	h.send(id, "/bestof compare fixes")
	result := h.result(ch)
	if result.IsError || result.AttemptGroupId == "" {
		t.Fatal(result)
	}
	ctx, cancel := context.WithTimeout(h.ctx, 45*time.Second)
	defer cancel()
	watch, err := h.client.WatchAttemptGroup(ctx, connect.NewRequest(&agentv1.WatchAttemptGroupRequest{Id: result.AttemptGroupId}))
	if err != nil {
		t.Fatal(err)
	}
	defer watch.Close()
	for watch.Receive() {
		g := watch.Msg().GetGroup()
		if g == nil || len(g.Attempts) != 2 || g.Parallel != 1 || g.BudgetUsd != 2.5 {
			t.Fatal(g)
		}
		for _, a := range g.Attempts {
			if a.State == agentv1.AttemptState_ATTEMPT_STATE_FAILED {
				t.Fatal(a)
			}
		}
		if g.Attempts[0].State != agentv1.AttemptState_ATTEMPT_STATE_IDLE || g.Attempts[1].State != agentv1.AttemptState_ATTEMPT_STATE_IDLE {
			continue
		}
		if g.Attempts[0].SessionId == g.Attempts[1].SessionId || g.Attempts[0].Branch == g.Attempts[1].Branch {
			t.Fatal(g)
		}
		if _, err := h.client.KeepAttempt(ctx, connect.NewRequest(&agentv1.KeepAttemptRequest{GroupId: g.Id, Index: 1})); err != nil {
			t.Fatal(err)
		}
		res, err := h.client.DiscardAttempts(ctx, connect.NewRequest(&agentv1.DiscardAttemptsRequest{GroupId: g.Id}))
		if err != nil {
			t.Fatal(err)
		}
		if !res.Msg.Group.Attempts[1].Kept || res.Msg.Group.Attempts[0].State != agentv1.AttemptState_ATTEMPT_STATE_DISCARDED {
			t.Fatal(res.Msg)
		}
		return
	}
	t.Fatalf("comparison ended early: %v", watch.Err())
}

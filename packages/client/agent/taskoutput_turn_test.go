package agent_test

import (
	"context"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/xlsft/harness/packages/client/agent"
	"github.com/xlsft/harness/packages/client/bootstrap"
	fg "github.com/xlsft/harness/packages/client/internal/fakegateway"
	"github.com/xlsft/harness/packages/client/llm"
	"github.com/xlsft/harness/packages/client/permissions"
)

var pendingTaskID = regexp.MustCompile(`background task (b[0-9a-f]+)`)

func lastBackgroundTaskID(r *llm.Request) string {
	return pendingTaskID.FindStringSubmatch(fg.ResultText(fg.LastToolResults(r)[0]))[1]
}

func TestVisibleAnswerEndsTurnWhileTaskOutputRuns(t *testing.T) {
	e := setup(t, func(n int, r *llm.Request) fg.Reply {
		switch n {
		case 0:
			return fg.Reply{Events: fg.Message("m1", fg.ToolUse("b1", "Bash", map[string]any{"description": "test", "command": "sleep 2; echo bg-finished", "run_in_background": true}))}
		case 1:
			id := lastBackgroundTaskID(r)
			return fg.Reply{Events: fg.Message("m2", fg.Text("Started. I will report when it finishes."), fg.ToolUse("t1", "TaskOutput", map[string]any{"task_id": id, "block": true, "timeout": 1, "description": "background command"}))}
		default:
			return fg.Reply{Events: fg.Message("m3", fg.Text("background finished"))}
		}
	})
	s := e.open(t, func(o *bootstrap.Options) { o.PermissionMode = permissions.ModeBypassPermissions })
	results := make(chan agent.TurnResult, 2)
	drv := agent.NewDriver(context.Background(), s.Agent, func(r agent.TurnResult) { results <- r })
	s.Agent.SetWake(drv.Wake)
	if drv.Submit("", prompt("start it")) {
		t.Fatal("the first message must start a turn")
	}
	awaitResult := func() agent.TurnResult {
		t.Helper()
		select {
		case r := <-results:
			return r
		case <-time.After(5 * time.Second):
			t.Fatal("timed out waiting for a turn result")
			return agent.TurnResult{}
		}
	}

	first := awaitResult()
	if first.Subtype != agent.SubtypeSuccess || first.Result != "Started. I will report when it finishes." {
		t.Fatalf("first turn = %+v", first)
	}
	if got := len(mainRequests(e.srv)); got != 2 {
		t.Fatalf("visible answer followed by a pending TaskOutput made %d requests, want 2", got)
	}
	checkPairing(t, s.Agent.Messages())

	second := awaitResult()
	drv.Wait()
	if second.Subtype != agent.SubtypeSuccess || second.Result != "background finished" {
		t.Fatalf("notification turn = %+v", second)
	}
	reqs := mainRequests(e.srv)
	if len(reqs) != 3 {
		t.Fatalf("background completion made %d total requests, want 3", len(reqs))
	}
	if txt := reqText(reqs[2]); !strings.Contains(txt, "Background task") || !strings.Contains(txt, "bg-finished") {
		t.Fatalf("background completion reminder missing:\n%s", txt)
	}
	checkPairing(t, s.Agent.Messages())
}

func TestPendingTaskOutputDoesNotEndTurnWithoutVisibleText(t *testing.T) {
	e := setup(t, func(n int, r *llm.Request) fg.Reply {
		switch n {
		case 0:
			return fg.Reply{Events: fg.Message("m1", fg.ToolUse("b1", "Bash", map[string]any{"description": "test", "command": "sleep 2", "run_in_background": true}))}
		case 1:
			id := lastBackgroundTaskID(r)
			return fg.Reply{Events: fg.Message("m2", fg.ToolUse("t1", "TaskOutput", map[string]any{"task_id": id, "block": true, "timeout": 1, "description": "background command"}))}
		default:
			return fg.Reply{Events: fg.Message("m3", fg.Text("handled"))}
		}
	})
	s := e.open(t, func(o *bootstrap.Options) { o.PermissionMode = permissions.ModeBypassPermissions })
	res := s.Agent.RunTurn(context.Background(), prompt("start it"))
	if res.Subtype != agent.SubtypeSuccess || res.Result != "handled" {
		t.Fatalf("turn = %+v", res)
	}
	if got := len(mainRequests(e.srv)); got != 3 {
		t.Fatalf("a tool-only message made %d requests, want 3", got)
	}
}

func TestFinishedTaskOutputContinuesAfterVisibleText(t *testing.T) {
	e := setup(t, func(n int, r *llm.Request) fg.Reply {
		switch n {
		case 0:
			return fg.Reply{Events: fg.Message("m1", fg.ToolUse("b1", "Bash", map[string]any{"description": "test", "command": "echo bg-out", "run_in_background": true}))}
		case 1:
			id := lastBackgroundTaskID(r)
			return fg.Reply{Events: fg.Message("m2", fg.Text("The command has finished."), fg.ToolUse("t1", "TaskOutput", map[string]any{"task_id": id, "block": true, "timeout": 5000, "description": "background command"}))}
		default:
			return fg.Reply{Events: fg.Message("m3", fg.Text("handled finish"))}
		}
	})
	s := e.open(t, func(o *bootstrap.Options) { o.PermissionMode = permissions.ModeBypassPermissions })
	res := s.Agent.RunTurn(context.Background(), prompt("start it"))
	if res.Subtype != agent.SubtypeSuccess || res.Result != "handled finish" {
		t.Fatalf("turn = %+v", res)
	}
	if got := len(mainRequests(e.srv)); got != 3 {
		t.Fatalf("a finished TaskOutput made %d requests, want 3", got)
	}
}

func TestVisibleTextDoesNotEndOrdinaryToolTurn(t *testing.T) {
	e := setup(t, func(n int, r *llm.Request) fg.Reply {
		if n == 0 {
			return fg.Reply{Events: fg.Message("m1", fg.Text("Checking the files."), fg.ToolUse("g1", "Glob", map[string]any{"pattern": "*.md"}))}
		}
		return fg.Reply{Events: fg.Message("m2", fg.Text("ordinary tool handled"))}
	})
	s := e.open(t, nil)
	res := s.Agent.RunTurn(context.Background(), prompt("search"))
	if res.Subtype != agent.SubtypeSuccess || res.Result != "ordinary tool handled" {
		t.Fatalf("turn = %+v", res)
	}
	if got := len(mainRequests(e.srv)); got != 2 {
		t.Fatalf("an ordinary tool call made %d requests, want 2", got)
	}
}

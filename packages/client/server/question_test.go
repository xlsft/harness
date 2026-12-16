package server_test

import (
	"strings"
	"testing"

	"connectrpc.com/connect"

	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	fg "github.com/xlsft/harness/packages/client/internal/fakegateway"
	"github.com/xlsft/harness/packages/client/llm"
)

// askOnce asks one single-choice question on the first main request and
// answers "done" to everything else.
func askOnce(n int, r *llm.Request) fg.Reply {
	if n == 0 {
		return fg.Reply{Events: fg.Message("m", fg.ToolUse("q", "AskUserQuestion", map[string]any{"waitForAnswer": true, "questions": []any{
			map[string]any{"question": "Which database?", "header": "DB", "type": "single", "options": []any{
				map[string]any{"label": "Postgres", "recommended": true}, map[string]any{"label": "SQLite", "description": "embedded"}}},
			map[string]any{"question": "Ship it?", "header": "Ship", "type": "yes_no", "allowOther": false},
		}}))}
	}
	return fg.Reply{Events: fg.Message("m_done", fg.Text("done"))}
}

func (h *harness) answer(req *agentv1.AnswerQuestionRequest) error {
	_, err := h.client.AnswerQuestion(h.ctx, connect.NewRequest(req))
	return err
}

// lastUserBlocks returns the blocks of the last user message of a request.
func lastUserBlocks(r *llm.Request) []llm.ContentBlock {
	return r.Messages[len(r.Messages)-1].Content
}

func TestQuestionWireFormat(t *testing.T) {
	h := startHarness(t, askOnce, nil)
	sid, ch := h.create(&agentv1.CreateSessionRequest{})
	h.send(sid, "go")
	var resolved *agentv1.QuestionResolved
	var q *agentv1.Question
	h.until(ch, func(ev *agentv1.SessionEvent) bool {
		switch {
		case ev.GetQuestion() != nil:
			q = ev.GetQuestion()
			// Invalid answers are rejected and the question keeps waiting.
			bad := &agentv1.AnswerQuestionRequest{SessionId: sid, RequestId: q.RequestId, Answers: []*agentv1.QuestionAnswer{{Selected: []string{"MySQL"}}, {Skipped: true}}}
			if err := h.answer(bad); connect.CodeOf(err) != connect.CodeInvalidArgument {
				t.Fatalf("invalid answer: %v", err)
			}
			cancel := &agentv1.AnswerQuestionRequest{SessionId: sid, RequestId: q.RequestId, Outcome: agentv1.QuestionOutcome_QUESTION_OUTCOME_CANCELLED}
			if err := h.answer(cancel); connect.CodeOf(err) != connect.CodeInvalidArgument {
				t.Fatalf("cancel outcome: %v", err)
			}
			good := &agentv1.AnswerQuestionRequest{SessionId: sid, RequestId: q.RequestId, Answers: []*agentv1.QuestionAnswer{{Text: "MySQL"}, {Skipped: true}}}
			if err := h.answer(good); err != nil {
				t.Fatal(err)
			}
		case ev.GetQuestionResolved() != nil:
			resolved = ev.GetQuestionResolved()
		}
		return isTurnFinished(ev)
	})
	it := q.GetItems()
	if len(it) != 2 || it[0].Type != agentv1.QuestionItem_TYPE_SINGLE || !it[0].AllowOther || !it[0].Options[0].Recommended ||
		it[1].Type != agentv1.QuestionItem_TYPE_YES_NO || it[1].AllowOther || len(it[1].Options) != 2 || it[1].Options[0].Label != "Yes" {
		t.Fatalf("question %+v", q)
	}
	if resolved.Outcome != agentv1.QuestionOutcome_QUESTION_OUTCOME_ANSWERED || resolved.ResolvedBy != "local" ||
		len(resolved.Answers) != 2 || resolved.Answers[0].Text != "MySQL" || !resolved.Answers[1].Skipped {
		t.Fatalf("resolved %+v", resolved)
	}
	tr := lastResultText(h.gw.Requests()[1])
	if !strings.Contains(tr, `[{"question":"Which database?","selected":[],"other":"MySQL"},{"question":"Ship it?","skipped":true}]`) {
		t.Fatalf("result %q", tr)
	}
}

// A new chat message (including NOW) skips the whole multi-step card. The
// asking turn ends after its skipped tool result, and the queued message
// starts the next turn exactly once.
func TestQuestionNewMessageSkipsAndStartsNextTurn(t *testing.T) {
	h := startHarness(t, askOnce, nil)
	sid, ch := h.create(&agentv1.CreateSessionRequest{})
	h.send(sid, "go")
	var reqID string
	var resolved *agentv1.QuestionResolved
	var nextUser *agentv1.UserMessage
	var results []agentv1.TurnFinished_Result
	queueBeforeResolve, deliveries := false, 0
	messageAfterFirstFinish := false
	h.until(ch, func(ev *agentv1.SessionEvent) bool {
		switch {
		case ev.GetQuestion() != nil:
			reqID = ev.GetQuestion().RequestId
			msg := &agentv1.AnswerQuestionRequest{SessionId: sid, RequestId: reqID, Outcome: agentv1.QuestionOutcome_QUESTION_OUTCOME_MESSAGE}
			if err := h.answer(msg); connect.CodeOf(err) != connect.CodeFailedPrecondition {
				t.Fatalf("message without queue: %v", err)
			}
			h.sendID(sid, "m1", "first note", agentv1.SendUserMessageRequest_DELIVERY_NOW)
		case ev.GetQueueChanged() != nil:
			if len(ev.GetQueueChanged().Queued) > 0 && resolved == nil {
				queueBeforeResolve = true
			}
		case ev.GetQuestionResolved() != nil:
			resolved = ev.GetQuestionResolved()
			// The card has already closed: a late explicit answer cannot resolve it
			// again or consume the new message.
			if err := h.answer(&agentv1.AnswerQuestionRequest{SessionId: sid, RequestId: reqID,
				Outcome: agentv1.QuestionOutcome_QUESTION_OUTCOME_SKIPPED}); connect.CodeOf(err) != connect.CodeNotFound {
				t.Fatalf("late answer after auto-skip: %v", err)
			}
		case ev.GetUserMessage() != nil:
			for _, id := range ev.GetUserMessage().GetClientUuids() {
				if id == "m1" {
					deliveries++
					nextUser = ev.GetUserMessage()
					messageAfterFirstFinish = len(results) == 1
				}
			}
		case ev.GetTurnFinished() != nil:
			results = append(results, ev.GetTurnFinished().Result)
			return len(results) == 2
		}
		return false
	})
	if resolved == nil || resolved.Outcome != agentv1.QuestionOutcome_QUESTION_OUTCOME_SKIPPED || !queueBeforeResolve {
		t.Fatalf("resolved %+v, queue first %v", resolved, queueBeforeResolve)
	}
	if len(results) != 2 || results[0] != agentv1.TurnFinished_RESULT_SUCCESS || results[1] != agentv1.TurnFinished_RESULT_SUCCESS {
		t.Fatalf("turns %v", results)
	}
	if deliveries != 1 || nextUser == nil || !messageAfterFirstFinish {
		t.Fatalf("new message deliveries %d, after first finish %v", deliveries, messageAfterFirstFinish)
	}
	if ids := nextUser.GetClientUuids(); len(ids) != 1 || ids[0] != "m1" {
		t.Fatalf("next turn ids %v", ids)
	}
	reqs := h.gw.Requests()
	if len(reqs) != 2 {
		t.Fatalf("requests %d: the skipped question must not get its own answer", len(reqs))
	}
	blocks := lastUserBlocks(reqs[1])
	if len(blocks) == 0 || blocks[len(blocks)-1].Text != "first note" {
		t.Fatalf("next turn input: %+v", blocks)
	}
	if txt := allText(reqs[1]); !strings.Contains(txt, "starts a new turn") {
		t.Fatalf("skipped tool result missing from history: %s", txt)
	}
}

// Parallel question calls all close, including a call that starts just after
// the new message claims the earlier cards.
func TestQuestionNewMessageSkipsParallelCards(t *testing.T) {
	question := func(text string) map[string]any {
		return map[string]any{"waitForAnswer": true, "questions": []any{map[string]any{"question": text, "header": "Pick", "type": "text"}}}
	}
	h := startHarness(t, func(n int, r *llm.Request) fg.Reply {
		if n == 0 {
			return fg.Reply{Events: fg.Message("m", fg.ToolUse("q1", "AskUserQuestion", question("First?")), fg.ToolUse("q2", "AskUserQuestion", question("Second?")))}
		}
		return fg.Reply{Events: fg.Message("m_done", fg.Text("done"))}
	}, nil)
	sid, ch := h.create(&agentv1.CreateSessionRequest{})
	h.send(sid, "go")
	sent := false
	resolved := map[string]agentv1.QuestionOutcome{}
	var results []agentv1.TurnFinished_Result
	h.until(ch, func(ev *agentv1.SessionEvent) bool {
		if ev.GetQuestion() != nil && !sent {
			sent = true
			h.sendID(sid, "m1", "new task", agentv1.SendUserMessageRequest_DELIVERY_QUEUE)
		}
		if r := ev.GetQuestionResolved(); r != nil {
			resolved[r.RequestId] = r.Outcome
		}
		if ev.GetTurnFinished() != nil {
			results = append(results, ev.GetTurnFinished().Result)
		}
		return len(results) == 2
	})
	if len(resolved) != 2 {
		t.Fatalf("pending cards left: %+v", resolved)
	}
	for id, outcome := range resolved {
		if outcome != agentv1.QuestionOutcome_QUESTION_OUTCOME_SKIPPED {
			t.Fatalf("%s outcome %v", id, outcome)
		}
	}
	reqs := h.gw.Requests()
	if len(results) != 2 || results[0] != agentv1.TurnFinished_RESULT_SUCCESS || results[1] != agentv1.TurnFinished_RESULT_SUCCESS {
		t.Fatalf("turns %v", results)
	}
	if len(reqs) != 2 {
		t.Fatalf("requests %d", len(reqs))
	}
	if blocks := lastUserBlocks(reqs[1]); len(blocks) == 0 || blocks[len(blocks)-1].Text != "new task" {
		t.Fatalf("new task did not start the next turn: %+v", blocks)
	}
}

// An explicit answer that claims the card first is never rewritten into an
// automatic skip. A message sent while the answered turn is generating remains
// queued and starts the following turn.
func TestQuestionExplicitAnswerBeforeMessage(t *testing.T) {
	secondStarted := make(chan struct{})
	releaseSecond := make(chan struct{})
	h := startHarness(t, func(n int, r *llm.Request) fg.Reply {
		if n == 1 {
			close(secondStarted)
			<-releaseSecond
		}
		return askOnce(n, r)
	}, nil)
	sid, ch := h.create(&agentv1.CreateSessionRequest{})
	h.send(sid, "go")
	var resolved *agentv1.QuestionResolved
	var results []agentv1.TurnFinished_Result
	h.until(ch, func(ev *agentv1.SessionEvent) bool {
		switch {
		case ev.GetQuestion() != nil:
			if err := h.answer(&agentv1.AnswerQuestionRequest{SessionId: sid, RequestId: ev.GetQuestion().RequestId,
				Answers: []*agentv1.QuestionAnswer{{Selected: []string{"SQLite"}}, {Selected: []string{"Yes"}}}}); err != nil {
				t.Fatal(err)
			}
			<-secondStarted
			h.sendID(sid, "after", "after answer", agentv1.SendUserMessageRequest_DELIVERY_QUEUE)
			close(releaseSecond)
		case ev.GetQuestionResolved() != nil:
			resolved = ev.GetQuestionResolved()
		case ev.GetTurnFinished() != nil:
			results = append(results, ev.GetTurnFinished().Result)
			return len(results) == 2
		}
		return false
	})
	if resolved == nil || resolved.Outcome != agentv1.QuestionOutcome_QUESTION_OUTCOME_ANSWERED {
		t.Fatalf("resolved %+v", resolved)
	}
	if len(results) != 2 || results[0] != agentv1.TurnFinished_RESULT_SUCCESS || results[1] != agentv1.TurnFinished_RESULT_SUCCESS {
		t.Fatalf("turns %v", results)
	}
	reqs := h.gw.Requests()
	if len(reqs) != 3 {
		t.Fatalf("requests %d", len(reqs))
	}
	answered := lastUserBlocks(reqs[1])
	if len(answered) != 1 || answered[0].Type != llm.BlockToolResult || !strings.Contains(fg.ResultText(answered[0]), `"selected":["SQLite"]`) {
		t.Fatalf("answered result: %+v", answered)
	}
	if blocks := lastUserBlocks(reqs[2]); len(blocks) != 1 || blocks[0].Text != "after answer" {
		t.Fatalf("queued message did not start the next turn: %+v", blocks)
	}
}

// "Answer with message" remains an explicit action for messages that were
// queued while the model was generating the question, before the card opened.
func TestQuestionAnswerWithMessage(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	h := startHarness(t, func(n int, r *llm.Request) fg.Reply {
		if n == 0 {
			close(started)
			<-release
		}
		return askOnce(n, r)
	}, nil)
	sid, ch := h.create(&agentv1.CreateSessionRequest{})
	h.send(sid, "go")
	<-started
	h.send(sid, "SQLite, and")
	h.send(sid, "do not ship yet")
	close(release)
	var reqID string
	var resolved *agentv1.QuestionResolved
	queued, answered, queueCleared := false, false, false
	h.until(ch, func(ev *agentv1.SessionEvent) bool {
		switch {
		case ev.GetQuestion() != nil:
			reqID = ev.GetQuestion().RequestId
		case ev.GetQueueChanged() != nil && len(ev.GetQueueChanged().Queued) == 2:
			queued = true
		case ev.GetQueueChanged() != nil && len(ev.GetQueueChanged().Queued) == 0 && resolved == nil:
			queueCleared = true
		case ev.GetQuestionResolved() != nil:
			resolved = ev.GetQuestionResolved()
		}
		if reqID != "" && queued && !answered {
			answered = true
			if err := h.answer(&agentv1.AnswerQuestionRequest{SessionId: sid, RequestId: reqID,
				Outcome: agentv1.QuestionOutcome_QUESTION_OUTCOME_MESSAGE}); err != nil {
				t.Fatal(err)
			}
		}
		return isTurnFinished(ev)
	})
	if !queueCleared {
		t.Fatal("queue not cleared before the answer")
	}
	if resolved == nil || resolved.Outcome != agentv1.QuestionOutcome_QUESTION_OUTCOME_MESSAGE || resolved.Message != "SQLite, and\n\ndo not ship yet" {
		t.Fatalf("resolved %+v", resolved)
	}
	blocks := lastUserBlocks(h.gw.Requests()[1])
	if len(blocks) != 1 || blocks[0].Type != llm.BlockToolResult {
		t.Fatalf("messages delivered twice: %+v", blocks)
	}
	if tr := fg.ResultText(blocks[0]); !strings.Contains(tr, "free-form answer") || !strings.HasSuffix(tr, "SQLite, and\n\ndo not ship yet") {
		t.Fatalf("result %q", tr)
	}
}

func TestQuestionSkip(t *testing.T) {
	h := startHarness(t, askOnce, nil)
	sid, ch := h.create(&agentv1.CreateSessionRequest{})
	h.send(sid, "go")
	var resolved *agentv1.QuestionResolved
	h.until(ch, func(ev *agentv1.SessionEvent) bool {
		switch {
		case ev.GetQuestion() != nil:
			if err := h.answer(&agentv1.AnswerQuestionRequest{SessionId: sid, RequestId: ev.GetQuestion().RequestId,
				Outcome: agentv1.QuestionOutcome_QUESTION_OUTCOME_SKIPPED}); err != nil {
				t.Fatal(err)
			}
		case ev.GetQuestionResolved() != nil:
			resolved = ev.GetQuestionResolved()
		}
		return isTurnFinished(ev)
	})
	if resolved.Outcome != agentv1.QuestionOutcome_QUESTION_OUTCOME_SKIPPED {
		t.Fatalf("resolved %+v", resolved)
	}
	if tr := lastResultText(h.gw.Requests()[1]); !strings.Contains(tr, "Decide yourself") {
		t.Fatalf("result %q", tr)
	}
}

// Stop cancels the question; the turn ends interrupted.
func TestQuestionCancelledOnStop(t *testing.T) {
	h := startHarness(t, askOnce, nil)
	sid, ch := h.create(&agentv1.CreateSessionRequest{})
	h.send(sid, "go")
	var resolved *agentv1.QuestionResolved
	var reqID string
	got := h.until(ch, func(ev *agentv1.SessionEvent) bool {
		switch {
		case ev.GetQuestion() != nil:
			reqID = ev.GetQuestion().RequestId
			h.interrupt(sid)
		case ev.GetQuestionResolved() != nil:
			resolved = ev.GetQuestionResolved()
		}
		return isTurnFinished(ev)
	})
	if resolved == nil || resolved.Outcome != agentv1.QuestionOutcome_QUESTION_OUTCOME_CANCELLED || resolved.ResolvedBy != "interrupt" {
		t.Fatalf("resolved %+v", resolved)
	}
	if r := got[len(got)-1].GetTurnFinished().Result; r != agentv1.TurnFinished_RESULT_INTERRUPTED {
		t.Fatalf("turn %v", r)
	}
	if err := h.answer(&agentv1.AnswerQuestionRequest{SessionId: sid, RequestId: reqID, Outcome: agentv1.QuestionOutcome_QUESTION_OUTCOME_SKIPPED}); connect.CodeOf(err) != connect.CodeNotFound {
		t.Fatalf("answer after cancel: %v", err)
	}
}

// A frontend that reconnects (tab closed and reopened) gets the open
// question from the event log, still waiting, and can answer it.
func TestQuestionSurvivesResubscribe(t *testing.T) {
	h := startHarness(t, askOnce, nil)
	sid, ch := h.create(&agentv1.CreateSessionRequest{})
	h.send(sid, "go")
	h.until(ch, func(ev *agentv1.SessionEvent) bool { return ev.GetQuestion() != nil })
	ch2 := h.subscribe(sid)
	var reqID string
	needsInput := false
	h.until(ch2, func(ev *agentv1.SessionEvent) bool {
		if ev.GetQuestionResolved() != nil {
			t.Fatal("question resolved before the answer")
		}
		if ev.GetSessionUpdated() != nil {
			needsInput = ev.GetSessionUpdated().Status == agentv1.SessionStatus_SESSION_STATUS_NEEDS_INPUT
		}
		if ev.GetQuestion() != nil {
			reqID = ev.GetQuestion().RequestId
		}
		return reqID != ""
	})
	if !needsInput {
		t.Fatal("replayed log does not show the session waiting for input")
	}
	if err := h.answer(&agentv1.AnswerQuestionRequest{SessionId: sid, RequestId: reqID, Outcome: agentv1.QuestionOutcome_QUESTION_OUTCOME_SKIPPED}); err != nil {
		t.Fatal(err)
	}
	h.until(ch2, isTurnFinished)
}

// A single model response can ask several independent questions. Only the
// first card appears, but the agent reaches its final answer without waiting.
func TestQuestionQueueContinuesAndWakes(t *testing.T) {
	question := func(text string) map[string]any {
		return map[string]any{"questions": []any{map[string]any{"question": text, "header": "Pick", "type": "text"}}}
	}
	h := startHarness(t, func(n int, r *llm.Request) fg.Reply {
		if n == 0 {
			return fg.Reply{Events: fg.Message("m", fg.ToolUse("q1", "AskUserQuestion", question("First?")), fg.ToolUse("q2", "AskUserQuestion", question("Second?")))}
		}
		return fg.Reply{Events: fg.Message("done", fg.Text("Independent work done"))}
	}, nil)
	sid, ch := h.create(&agentv1.CreateSessionRequest{})
	h.send(sid, "go")
	var first, second *agentv1.Question
	h.until(ch, func(ev *agentv1.SessionEvent) bool {
		if q := ev.GetQuestion(); q != nil {
			if first != nil || !q.NonBlocking || q.ToolUseId != "q1" {
				t.Fatalf("unexpected card %v", q)
			}
			first = q
		}
		if ev.GetSessionUpdated().GetStatus() == agentv1.SessionStatus_SESSION_STATUS_NEEDS_INPUT {
			t.Fatal("question suspended work")
		}
		return isTurnFinished(ev)
	})
	if first == nil || len(h.gw.Requests()) != 2 {
		t.Fatal("agent did not continue")
	}
	answer := &agentv1.AnswerQuestionRequest{SessionId: sid, RequestId: first.RequestId, Answers: []*agentv1.QuestionAnswer{{Text: "Blue"}}}
	if err := h.answer(answer); err != nil {
		t.Fatal(err)
	}
	if err := h.answer(answer); connect.CodeOf(err) != connect.CodeNotFound {
		t.Fatalf("duplicate: %v", err)
	}
	h.until(ch, func(ev *agentv1.SessionEvent) bool {
		if q := ev.GetQuestion(); q != nil {
			second = q
		}
		return isTurnFinished(ev)
	})
	if second.GetToolUseId() != "q2" {
		t.Fatal("second question missing")
	}
	var text string
	for _, b := range lastUserBlocks(h.gw.Requests()[2]) {
		text += b.Text
	}
	if !strings.Contains(text, "Blue") || !strings.Contains(text, "First?") {
		t.Fatalf("missing answer %s", text)
	}
	if err := h.answer(&agentv1.AnswerQuestionRequest{SessionId: sid, RequestId: second.RequestId, Outcome: agentv1.QuestionOutcome_QUESTION_OUTCOME_SKIPPED}); err != nil {
		t.Fatal(err)
	}
	h.until(ch, isTurnFinished)
}

func TestQuestionReplyDuringWork(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	h := startHarness(t, func(n int, r *llm.Request) fg.Reply {
		switch n {
		case 0:
			return fg.Reply{Events: fg.Message("ask", fg.ToolUse("colour", "AskUserQuestion", map[string]any{"questions": []any{map[string]any{"question": "Colour?", "header": "Theme", "type": "text"}}}))}
		case 1:
			close(started)
			<-release
			return fg.Reply{Events: fg.Message("progress", fg.ToolUse("ls", "Glob", map[string]any{"pattern": "*.txt"}))}
		default:
			return fg.Reply{Events: fg.Message("done", fg.Text("Done"))}
		}
	}, nil)
	sid, ch := h.create(&agentv1.CreateSessionRequest{})
	h.send(sid, "go")
	var card *agentv1.Question
	h.until(ch, func(ev *agentv1.SessionEvent) bool { card = ev.GetQuestion(); return card != nil })
	select {
	case <-started:
	case <-h.ctx.Done():
		close(release)
		t.Fatal("agent blocked on the question")
	}
	h.sendID(sid, "extra", "Also check tests", agentv1.SendUserMessageRequest_DELIVERY_QUEUE)
	err := h.answer(&agentv1.AnswerQuestionRequest{SessionId: sid, RequestId: card.RequestId, Answers: []*agentv1.QuestionAnswer{{Text: "Orange"}}})
	close(release)
	if err != nil {
		t.Fatal(err)
	}
	h.until(ch, isTurnFinished)
	requests := h.gw.Requests()
	if len(requests) != 3 {
		t.Fatalf("want continuation within original turn, got %d requests", len(requests))
	}
	var text string
	for _, m := range requests[2].Messages {
		for _, b := range m.Content {
			text += b.Text
		}
	}
	if strings.Count(text, "Orange") != 1 || !strings.Contains(text, "Also check tests") {
		t.Fatalf("missing or duplicate input: %s", text)
	}
}

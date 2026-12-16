package tui

import (
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	"testing"
)

func TestBlockingQuestionRestoresPostedDraft(t *testing.T) {
	m := &Model{status: "Working"}
	ask := func(id string, posted bool) {
		m.onEvent(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_Question{Question: &agentv1.Question{RequestId: id, NonBlocking: posted, Items: []*agentv1.QuestionItem{{Question: "Which?"}}}}})
	}
	ask("optional", true)
	draft := m.question
	draft.typing = true
	if m.status != "Working" {
		t.Fatal(m.status)
	}
	ask("required", false)
	if m.question.req.RequestId != "required" {
		t.Fatal("blocking question hidden")
	}
	m.onEvent(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_QuestionResolved{QuestionResolved: &agentv1.QuestionResolved{RequestId: "required"}}})
	if m.question != draft || !m.question.typing {
		t.Fatal("posted draft lost")
	}
}

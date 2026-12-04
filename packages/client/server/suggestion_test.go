package server_test

import (
	"strings"
	"testing"

	"connectrpc.com/connect"

	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	fg "github.com/xlsft/harness/packages/client/internal/fakegateway"
	"github.com/xlsft/harness/packages/client/llm"
)

func TestSuggestNextPromptUsesSmallAuxiliaryModel(t *testing.T) {
	var asked *llm.Request
	h := startHarnessSrv(t, func(_ int, r *llm.Request) fg.Reply {
		if r.Metadata != nil && r.Metadata.RequestClass == "auxiliary" {
			asked = r
			return fg.Reply{Events: fg.Message("suggestion", fg.Text(`"Run the focused parser tests"`))}
		}
		return fg.Reply{Events: fg.Message("answer", fg.Text("Implemented the parser fix."))}
	}, nil, nil, noAITitles)
	h.gw.Models = []string{"main", "small"}
	sid, ch := h.create(&agentv1.CreateSessionRequest{Model: "main"})
	h.send(sid, "fix the parser")
	h.until(ch, isTurnFinished)

	res, err := h.client.SuggestNextPrompt(h.ctx, connect.NewRequest(&agentv1.SuggestNextPromptRequest{SessionId: sid}))
	if err != nil || res.Msg.Suggestion != "Run the focused parser tests" {
		t.Fatalf("suggestion: %q, %v", res.Msg.Suggestion, err)
	}
	if asked == nil {
		t.Fatal("the small model was not asked")
	}
	if asked.Model != "small" || asked.Metadata.RequestClass != "auxiliary" || asked.Metadata.SessionID != sid || len(asked.Tools) != 0 || asked.MaxTokens != 48 {
		t.Fatalf("auxiliary request: %+v", asked)
	}
	if got := asked.Messages[0].Text(); !strings.Contains(got, "fix the parser") || !strings.Contains(got, "Implemented the parser fix") {
		t.Fatalf("conversation: %q", got)
	}
	if got := len(h.gw.Requests()); got != 2 {
		t.Fatalf("suggestion started extra agent requests: %d", got)
	}
}

func TestSuggestNextPromptWithoutConversationDoesNotCallTheModel(t *testing.T) {
	h := startHarnessSrv(t, nil, nil, nil, noAITitles)
	sid, _ := h.create(&agentv1.CreateSessionRequest{})
	res, err := h.client.SuggestNextPrompt(h.ctx, connect.NewRequest(&agentv1.SuggestNextPromptRequest{SessionId: sid}))
	if err != nil || res.Msg.Suggestion != "" {
		t.Fatalf("empty suggestion: %q, %v", res.Msg.Suggestion, err)
	}
	if got := len(h.gw.Requests()); got != 0 {
		t.Fatalf("an empty conversation made %d model requests", got)
	}
}

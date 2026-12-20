package server_test

import (
	"strings"
	"testing"

	"connectrpc.com/connect"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
)

func TestReactionNotice(t *testing.T) {
	rec := &recording{}
	h := startHarness(t, rec.respond, trusted())
	sid, ch := h.create(&agentv1.CreateSessionRequest{})
	h.send(sid, "first")
	events := h.until(ch, isTurnFinished)
	m := &agentv1.SendUserMessageRequest{SessionId: sid, ReactionTurn: events[len(events)-1].Seq, ReactionEmoji: "👍", ReactionName: "thumbs up"}
	send := func() error {
		_, err := h.client.SendUserMessage(h.ctx, connect.NewRequest(m))
		return err
	}
	if err := send(); err != nil {
		t.Fatal(err)
	}
	h.until(ch, func(ev *agentv1.SessionEvent) bool {
		if ev.GetUserMessage() != nil || ev.GetTurnStarted() != nil {
			t.Fatal("reaction started a turn")
		}
		return ev.GetNotice().GetKind() == "reaction"
	})
	if err := send(); err != nil {
		t.Fatal(err)
	}
	m.ReactionEmoji = "🔥"
	m.ReactionName = "fire"
	if err := send(); connect.CodeOf(err) != connect.CodeAlreadyExists {
		t.Fatalf("replacement: %v", err)
	}
	for _, ev := range h.until(ch, isTurnFinished) {
		if ev.GetUserMessage() != nil {
			t.Fatal("reaction created a user message")
		}
	}
	if got := allText(rec.last(t)); strings.Count(got, "👍 (thumbs up)") != 1 || strings.Contains(got, "🔥") || strings.Contains(got, "reacted to answer turn") {
		t.Fatalf("unexpected reminder: %s", got)
	}
}

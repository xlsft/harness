package server

import (
	"testing"

	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
)

func TestLocalAttemptPromptSelectsItsVariantByIndex(t *testing.T) {
	g := &agentv1.AttemptGroup{Prompt: "legacy", Prompts: []string{"first", "second", "third"}}
	for i, want := range []string{"first", "second", "third"} {
		if got := localAttemptPrompt(g, int32(i)); got != want {
			t.Fatalf("attempt %d prompt = %q, want %q", i, got, want)
		}
	}
	if got := localAttemptPrompt(g, 9); got != "legacy" {
		t.Fatalf("missing variant fallback = %q", got)
	}
	if got := localAttemptPrompt(&agentv1.AttemptGroup{Prompt: "legacy"}, 0); got != "legacy" {
		t.Fatalf("legacy group prompt = %q", got)
	}
}

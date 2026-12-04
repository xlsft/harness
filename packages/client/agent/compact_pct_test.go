package agent

import (
	"testing"

	"github.com/xlsft/harness/packages/client/prompts"
	"github.com/xlsft/harness/packages/client/tools"
)

func TestAutoCompactPctDefaultAndEnvironmentOverride(t *testing.T) {
	t.Setenv("HARNESS_AUTOCOMPACT_PCT", "")
	a := New(Config{ContextWindow: 10_000, Bundle: &prompts.Bundle{}, Tools: tools.NewRegistry()})
	if got := a.ContextUsage().Threshold; got != 9500 {
		t.Fatalf("default threshold = %d, want 9500", got)
	}
	for value, want := range map[string]float64{"75": 0.75, "0.5": 0.5, "50%": 0.5} {
		t.Setenv("HARNESS_AUTOCOMPACT_PCT", value)
		if got := a.autoCompactPct(); got != want {
			t.Fatalf("HARNESS_AUTOCOMPACT_PCT=%q: got %v, want %v", value, got, want)
		}
	}
	a = New(Config{ContextWindow: 10_000, AutoCompactPct: 0.25, Bundle: &prompts.Bundle{}, Tools: tools.NewRegistry()})
	t.Setenv("HARNESS_AUTOCOMPACT_PCT", "75")
	if got := a.ContextUsage().Threshold; got != 2500 {
		t.Fatalf("explicit option threshold = %d, want 2500", got)
	}
}

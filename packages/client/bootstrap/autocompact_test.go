package bootstrap

import (
	"testing"

	"github.com/xlsft/harness/packages/client/settings"
)

func TestApplyAutoCompactPreference(t *testing.T) {
	t.Setenv("HARNESS_AUTOCOMPACT_PCT", "")
	for _, pct := range []int{25, 50, 75, 95} {
		o := Options{}
		applyAutoCompactPreference(&o, &settings.Settings{AutoCompactPct: pct})
		if want := float64(pct) / 100; o.AutoCompactPct != want {
			t.Fatalf("%d: got %v, want %v", pct, o.AutoCompactPct, want)
		}
		// Open passes this same option to agent.Config and subagent.Config.
	}

	o := Options{AutoCompactPct: 0.5}
	applyAutoCompactPreference(&o, &settings.Settings{AutoCompactPct: 95})
	if o.AutoCompactPct != 0.5 {
		t.Fatalf("explicit option was replaced: %v", o.AutoCompactPct)
	}

	t.Setenv("HARNESS_AUTOCOMPACT_PCT", "25")
	o = Options{}
	applyAutoCompactPreference(&o, &settings.Settings{AutoCompactPct: 75})
	if o.AutoCompactPct != 0 {
		t.Fatalf("the agent must resolve the environment override itself, got %v", o.AutoCompactPct)
	}
}

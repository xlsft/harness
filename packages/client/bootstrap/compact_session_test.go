package bootstrap_test

import (
	"os"
	"path/filepath"
	"testing"
)

func TestAutoCompactPreferenceOnlyAffectsNewChats(t *testing.T) {
	t.Setenv("HARNESS_AUTOCOMPACT_PCT", "")
	e := newDeferralEnv(t, `{"autoCompactPct":75}`, nil)
	check := func(id string, pct int) string {
		t.Helper()
		s := e.open(t, id)
		defer s.Close()
		u := s.Agent.ContextUsage()
		if u.Window <= 0 || u.Threshold != u.Window*pct/100 {
			t.Fatalf("threshold %d of %d, want %d%%", u.Threshold, u.Window, pct)
		}
		return s.ID
	}
	id := check("", 75)
	if err := os.WriteFile(filepath.Join(e.proj, ".harness", "settings.json"), []byte(`{"autoCompactPct":25}`), 0600); err != nil {
		t.Fatal(err)
	}
	check(id, 75)
	check("", 25)
}

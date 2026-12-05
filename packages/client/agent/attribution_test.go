package agent

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/xlsft/harness/packages/client/llm"
	"github.com/xlsft/harness/packages/client/prompts"
	"github.com/xlsft/harness/packages/client/tools"
)

func TestCommitAttributionAndModelSwitch(t *testing.T) {
	a := New(Config{Bundle: &prompts.Bundle{}, Tools: tools.NewRegistry(), AttributionCommit: "Co-Authored-By: Project <project@example.com>"})
	text := systemText(a.systemBlocks("m1", "Display One"))
	for _, want := range []string{"Co-Authored-By: Project <project@example.com>", "Co-Authored-By: Display One via xlsft\\`s harness <dev@xlsft.com>"} {
		if !strings.Contains(text, want) {
			t.Fatalf("attribution missing %q:\n%s", want, text)
		}
	}
	a.SetModel("m2", "Display Two", 0)
	text = systemText(a.systemBlocks("m2", "Display Two"))
	if !strings.Contains(text, "Co-Authored-By: Display Two via xlsft\\`s harness <dev@xlsft.com>") || strings.Contains(text, "Co-Authored-By: Display One") {
		t.Fatalf("model switch attribution:\n%s", text)
	}

	a.cfg.NoContribution = true
	text = systemText(a.systemBlocks("m2", "Display Two"))
	if strings.Contains(text, "via xlsft") || strings.Contains(text, "Generated-By") || !strings.Contains(text, "Co-Authored-By: Project <project@example.com>") {
		t.Fatalf("contribution off must keep only repository policy:\n%s", text)
	}
}

func systemText(blocks []llm.SystemBlock) string {
	var b strings.Builder
	for _, block := range blocks {
		b.WriteString(block.Text)
	}
	return b.String()
}

func TestAttributionIsARealGitCommitTrailer(t *testing.T) {
	dir := t.TempDir()
	run := func(args ...string) string {
		t.Helper()
		cmd := exec.Command("git", args...)
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
		return string(out)
	}
	run("init", "-q")
	if err := os.WriteFile(filepath.Join(dir, "file.txt"), []byte("content\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	run("add", "file.txt")
	message := "test attribution\n\n" + commitAttribution("", "Display Model", false)
	run("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", message)
	body := run("log", "-1", "--format=%B")
	if !strings.Contains(body, "Co-Authored-By: Display Model via xlsft\\`s harness <dev@xlsft.com>") {
		t.Fatalf("commit body:\n%s", body)
	}
	trailers := run("log", "-1", "--format=%(trailers)")
	if !strings.Contains(trailers, "Co-Authored-By: Display Model via xlsft\\`s harness <dev@xlsft.com>") {
		t.Fatalf("git did not parse the co-author trailer:\n%s", trailers)
	}
}

package agent_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/xlsft/harness/packages/client/agent"
	"github.com/xlsft/harness/packages/client/bootstrap"
	fg "github.com/xlsft/harness/packages/client/internal/fakegateway"
	"github.com/xlsft/harness/packages/client/llm"
)

func TestMultiReadChecksEveryPathBeforeReading(t *testing.T) {
	var good, secret string
	e := setup(t, func(n int, r *llm.Request) fg.Reply {
		if n == 0 {
			good = filepath.Join(fg.Cwd(r), "good.txt")
			secret = filepath.Join(fg.Cwd(r), "secret.txt")
			if err := os.WriteFile(good, []byte("good\n"), 0o644); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(secret, []byte("secret\n"), 0o600); err != nil {
				t.Fatal(err)
			}
			return fg.Reply{Events: fg.Message("m1", fg.Text("reading both"), fg.ToolUse("mr1", "MultiRead", map[string]any{"file_paths": []string{good, secret}, "description": "two files"}))}
		}
		return fg.Reply{Events: fg.Message("m2", fg.Text("done"))}
	})
	s := e.open(t, func(o *bootstrap.Options) {
		o.AllowedTools = []string{"Read"}
		o.DisallowedTools = []string{"Read(secret.txt)"}
	})
	res := s.Agent.RunTurn(context.Background(), prompt("read them"))
	if len(res.PermissionDenials) != 1 || res.PermissionDenials[0].ToolName != "MultiRead" {
		t.Fatalf("denials = %+v", res.PermissionDenials)
	}
	if msg := s.ToolEnv.Files.CheckWritable(good); msg == "" {
		t.Fatal("the allowed file was read before the other path was rejected")
	}
	if msg := s.ToolEnv.Files.CheckWritable(secret); msg == "" {
		t.Fatal("the denied file was read")
	}
}

func TestMultiReadRunsAfterEveryPathIsAllowed(t *testing.T) {
	var first, second string
	e := setup(t, func(n int, r *llm.Request) fg.Reply {
		if n == 0 {
			first = filepath.Join(fg.Cwd(r), "first.txt")
			second = filepath.Join(fg.Cwd(r), "second.txt")
			if err := os.WriteFile(first, []byte("first\n"), 0o644); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(second, []byte("second\n"), 0o644); err != nil {
				t.Fatal(err)
			}
			return fg.Reply{Events: fg.Message("m1", fg.ToolUse("mr1", "MultiRead", map[string]any{"file_paths": []string{first, second}, "description": "two files"}))}
		}
		return fg.Reply{Events: fg.Message("m2", fg.Text("done"))}
	})
	s := e.open(t, func(o *bootstrap.Options) { o.AllowedTools = []string{"Read"} })
	res := s.Agent.RunTurn(context.Background(), prompt("read them"))
	if res.Subtype != agent.SubtypeSuccess || res.Result != "done" || len(res.PermissionDenials) != 0 {
		t.Fatalf("turn = %+v", res)
	}
	if msg := s.ToolEnv.Files.CheckWritable(first); msg != "" {
		t.Fatalf("first file was not read: %s", msg)
	}
	if msg := s.ToolEnv.Files.CheckWritable(second); msg != "" {
		t.Fatalf("second file was not read: %s", msg)
	}
}

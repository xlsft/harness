package tools

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMultiRead(t *testing.T) {
	env, dir := newTestEnv(t)
	a := filepath.Join(dir, "a.txt")
	b := filepath.Join(dir, "b.txt")
	if err := os.WriteFile(a, []byte("one\ntwo\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(b, []byte("alpha\nbeta\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	missing := filepath.Join(dir, "missing.txt")
	call := Call{Input: inputOf(t, map[string]any{"file_paths": []string{a, b, missing}, "limit": 1})}
	tool := &MultiRead{}
	hints := tool.PermissionHints(context.Background(), env, call)
	if len(hints.FilePaths) != 3 || hints.FilePaths[0] != a || hints.FilePaths[2] != missing {
		t.Fatalf("permission paths = %v", hints.FilePaths)
	}

	r := tool.Run(context.Background(), env, call)
	if r.IsError || r.Summary != "Read 2 files (1 failed)" {
		t.Fatalf("result: %+v\n%s", r, mtext(r))
	}
	text := mtext(r)
	first, second, third := strings.Index(text, "--- "+a+" ---"), strings.Index(text, "--- "+b+" ---"), strings.Index(text, "--- "+missing+" ---")
	if first < 0 || second <= first || third <= second {
		t.Fatalf("result order:\n%s", text)
	}
	if !strings.Contains(text, "one\n") || strings.Contains(text, "two\n") || !strings.Contains(text, "alpha\n") || strings.Contains(text, "beta\n") || !strings.Contains(text, "Error: File does not exist") {
		t.Fatalf("contents:\n%s", text)
	}
	structured := r.Structured.(map[string]any)
	if structured["succeeded"] != 2 || structured["failed"] != 1 || len(structured["files"].([]map[string]any)) != 3 {
		t.Fatalf("structured = %+v", structured)
	}
	if msg := env.Files.CheckWritable(a); msg != "" {
		t.Fatalf("MultiRead did not satisfy read-before-edit: %s", msg)
	}
}

func TestMultiReadLimitsAndPartialFailures(t *testing.T) {
	env, dir := newTestEnv(t)
	var paths []string
	for i := range MultiReadMaxFiles {
		p := filepath.Join(dir, string(rune('a'+i))+".txt")
		if err := os.WriteFile(p, []byte("x\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		paths = append(paths, p)
	}
	r := (&MultiRead{}).Run(context.Background(), env, Call{Input: inputOf(t, map[string]any{"file_paths": paths})})
	if r.IsError || r.Summary != "Read 10 files" {
		t.Fatalf("maximum batch: %+v", r)
	}
	paths = append(paths, filepath.Join(dir, "extra.txt"))
	if r := (&MultiRead{}).Run(context.Background(), env, Call{Input: inputOf(t, map[string]any{"file_paths": paths})}); !r.IsError {
		t.Fatal("11 paths must fail validation")
	}
	if r := (&MultiRead{}).Run(context.Background(), env, Call{Input: inputOf(t, map[string]any{"file_paths": []string{}})}); !r.IsError {
		t.Fatal("an empty batch must fail validation")
	}

	r = (&MultiRead{}).Run(context.Background(), env, Call{Input: inputOf(t, map[string]any{"file_paths": []string{paths[0], "relative.txt"}})})
	if r.IsError || !strings.Contains(mtext(r), "relative path") && !strings.Contains(mtext(r), "must be an absolute path") {
		t.Fatalf("one relative path must fail only its own entry: %+v\n%s", r, mtext(r))
	}
	r = (&MultiRead{}).Run(context.Background(), env, Call{Input: inputOf(t, map[string]any{"file_paths": []string{"relative.txt"}})})
	if !r.IsError {
		t.Fatal("all failed entries must make the call an error")
	}
}

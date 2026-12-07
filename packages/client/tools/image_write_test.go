package tools

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestWriteImage(t *testing.T) {
	env, cwd := imageEnv(t)
	var snapshots []string
	env.BeforeEditChecked = func(p string) error { snapshots = append(snapshots, p); return nil }

	t.Run("writes inside the folders with the extension of the format", func(t *testing.T) {
		p, err := WriteImage(env, filepath.Join(cwd, "shots", "page.png"), fakeJPEG, "image/jpeg")
		if err != nil {
			t.Fatal(err)
		}
		if filepath.Ext(p) != ".jpg" {
			t.Fatalf("path %s: the extension must follow the format", p)
		}
		if b, err := os.ReadFile(p); err != nil || string(b) != string(fakeJPEG) {
			t.Fatalf("file not written: %v", err)
		}
		if len(snapshots) != 1 || snapshots[0] != p {
			t.Fatalf("snapshots %v", snapshots)
		}
	})

	t.Run("scratchpad is allowed", func(t *testing.T) {
		p, err := WriteImage(env, filepath.Join(env.ScratchDir, "s.png"), fakePNG, "image/png")
		if err != nil || p != filepath.Join(env.ScratchDir, "s.png") {
			t.Fatalf("%s %v", p, err)
		}
	})

	t.Run("refuses outside the folders", func(t *testing.T) {
		outside := filepath.Join(filepath.Dir(cwd), "elsewhere.png")
		if _, err := WriteImage(env, outside, fakePNG, "image/png"); err == nil || !strings.Contains(err.Error(), "outside the session's folders") {
			t.Fatalf("err %v", err)
		}
		if _, err := os.Stat(outside); !os.IsNotExist(err) {
			t.Fatalf("nothing must be written, stat: %v", err)
		}
	})

	t.Run("refuses a relative path and a directory", func(t *testing.T) {
		if _, err := WriteImage(env, "rel.png", fakePNG, "image/png"); err == nil || !strings.Contains(err.Error(), "absolute") {
			t.Fatalf("err %v", err)
		}
		dir := filepath.Join(cwd, "d.png")
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if _, err := WriteImage(env, dir, fakePNG, "image/png"); err == nil || !strings.Contains(err.Error(), "directory") {
			t.Fatalf("err %v", err)
		}
	})
}

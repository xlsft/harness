package tools

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/xlsft/harness/packages/client/documents"
)

// WriteImage saves an image a tool produced (a screenshot) to path for the user: only inside the session's folders,
// with the extension of mediaType, atomically and with a rewind snapshot, like ImageGeneration's writes. It returns the
// path actually written.
func WriteImage(env *Env, path string, data []byte, mediaType string) (string, error) {
	if !filepath.IsAbs(path) {
		return "", fmt.Errorf("file_path must be an absolute path, got %q", path)
	}
	p := withImageExt(filepath.Clean(path), mediaType)
	if !insideFolders(p, imageFolders(env)) {
		return "", fmt.Errorf("%s is outside the session's folders (%s); images are written only inside them", p, strings.Join(env.WorkingDirs(), ", "))
	}
	st, err := os.Lstat(p)
	if err == nil && st.IsDir() {
		return "", fmt.Errorf("%s is a directory", p)
	}
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	if err := env.beforeEditChecked(p); err != nil {
		return "", fmt.Errorf("no rewind snapshot of %s could be taken, so it was not written: %w", p, err)
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return "", err
	}
	if err := documents.WriteAtomic(p, data, 0o644); err != nil {
		return "", fmt.Errorf("writing %s: %w", p, err)
	}
	env.Files.MarkRead(p)
	return p, nil
}

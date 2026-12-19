package agent

import (
	"context"
	"errors"
	"os"
	"time"
)

const folderCheckInterval = time.Second
const folderMissingNotice = "working_folder_missing"

var errFolderMissing = errors.New("The working folder disappeared. Work has stopped. Restore the folder or choose a new one, then send instructions to continue.")

// Follow the live session root, not the shell's directory or the folder at turn start.
// A permissions or transient I/O error is not evidence that the directory disappeared.
func (a *Agent) watchFolder(ctx context.Context, stop context.CancelCauseFunc) func() {
	env := a.cfg.ToolEnv
	if env == nil || env.CurrentDir() == "" {
		return func() {}
	}
	check := func() {
		path := env.CurrentDir()
		info, err := os.Stat(path)
		if (errors.Is(err, os.ErrNotExist) || (err == nil && !info.IsDir())) && path == env.CurrentDir() {
			stop(errFolderMissing)
		}
	}
	go func() {
		ticker := time.NewTicker(folderCheckInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				check()
			}
		}
	}()
	return check
}

func (a *Agent) interruptionMarker(ctx context.Context) string {
	if context.Cause(ctx) == errFolderMissing {
		return errFolderMissing.Error()
	}
	return a.interruptedText()
}

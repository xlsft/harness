package main

import (
	"context"
	"fmt"
	"os"

	"github.com/xlsft/harness/packages/client/rpc"
	"github.com/xlsft/harness/packages/client/selfupdate"
	"github.com/xlsft/harness/packages/client/server"
)

// Only the shell supplies its version. A command-line or SSH login is independent
// of desktop compatibility, even when it runs a copy of the bundled binary.
func rejectDesktop(ctx context.Context, url string, saved bool) bool {
	version := os.Getenv("HARNESS_DESKTOP_VERSION")
	if version == "" {
		return false
	}
	health := server.ReadServerHealth(ctx, rpc.HTTPClient(url), url)
	minimum := health.MinimumVersions["desktop"]
	if !selfupdate.Newer(minimum, version) {
		return false
	}
	jsonLine(map[string]any{
		"event": "error", "signed_in": false, "server": url,
		"message": fmt.Sprintf("Desktop %s requires an update to %s or later", version, minimum),
		"incompatible": map[string]any{
			"current": version, "minimum": minimum, "serverVersion": health.Version, "saved": saved,
		},
	})
	return true
}

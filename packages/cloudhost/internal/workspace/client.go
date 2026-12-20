package workspace

import (
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"os"
	"os/exec"
	"time"
)

const ClientPath = "/usr/local/lib/harness-cloudhost/harness-client"

// InstallClient publishes a verified copy of the packaged client in the guest.
// Guest paths are resolved entirely inside runsc, never by the host filesystem.
func InstallClient(ctx context.Context, id string) error {
	if !instancePattern.MatchString(id) {
		return fmt.Errorf("invalid instance ID")
	}
	file, err := os.Open(ClientPath)
	if err != nil {
		return err
	}
	defer file.Close()
	hash := sha256.New()
	if _, err = io.Copy(hash, file); err != nil {
		return err
	}
	if _, err = file.Seek(0, io.SeekStart); err != nil {
		return err
	}
	digest := fmt.Sprintf("%x", hash.Sum(nil))
	invoke := func(body string) *exec.Cmd {
		cmd := exec.CommandContext(ctx, "/usr/local/bin/runsc", "--root=/run/harness-cloudhost/runsc", "--platform=systrap", "--network=sandbox", "--overlay2=none", "exec", "--user=0:0", "--cwd=/", id, "/usr/bin/env", "-i", "PATH=/usr/bin:/bin", "/bin/sh", "-ec", body, "--", digest)
		cmd.Env = []string{"PATH=/usr/sbin:/usr/bin:/sbin:/bin"}
		cmd.WaitDelay = 5 * time.Second
		return cmd
	}
	if invoke(`test -x /usr/local/bin/harness-client && printf '%s  /usr/local/bin/harness-client\n' "$1" | sha256sum -c --status`).Run() == nil {
		return nil
	}
	cmd := invoke(`mkdir -p /usr/local/bin
tmp=$(mktemp /usr/local/bin/.harness-client.XXXXXXXX)
trap 'rm -f "$tmp"' EXIT
cat > "$tmp"
printf '%s  %s\n' "$1" "$tmp" | sha256sum -c --status
chmod 0755 "$tmp"
mv -fT "$tmp" /usr/local/bin/harness-client`)
	cmd.Stdin = io.LimitReader(file, 1<<30)
	return cmd.Run()
}

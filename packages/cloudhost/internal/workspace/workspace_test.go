package workspace

import (
	"crypto/sha256"
	"fmt"
	"slices"
	"strings"
	"testing"
)

func TestWorkspaceIdentity(t *testing.T) {
	for _, id := range []string{"", " ", "a\x00b", strings.Repeat("x", 1025)} {
		if ValidUser(id, "dev") {
			t.Fatalf("accepted invalid user ID %q", id)
		}
		if _, err := Command(t.Context(), "guest", id, "whoami"); err == nil {
			t.Fatal("accepted invalid command identity")
		}
	}
	for _, login := range []string{"root", "-r", "3", "x.y", "admin;id", "JEN", "username\n", strings.Repeat("a", 33)} {
		if ValidUser("id", login) {
			t.Fatalf("accepted invalid login %q", login)
		}
		if err := Ensure(t.Context(), "guest", "id", login); err == nil {
			t.Fatal("accepted invalid login")
		}
	}
	for _, login := range []string{"dev", "_guest", "team-1", strings.Repeat("x", 32)} {
		if !ValidUser("user-id", login) {
			t.Fatal(login)
		}
	}
	if _, err := Command(t.Context(), "--help", "id", "whoami"); err == nil {
		t.Fatal("accepted invalid instance")
	}
	if _, err := Command(t.Context(), "guest", "id"); err == nil {
		t.Fatal("accepted missing command")
	}
}

func TestWorkspaceArguments(t *testing.T) {
	t.Setenv("SECRET_HOST_VAR", "private")
	userID := "account/external-42"
	hash := fmt.Sprintf("%x", sha256.Sum256([]byte(userID)))
	args := []string{"/usr/bin/printf", "%s", "$(id);\necho", "--flag"}
	cmd, err := Command(t.Context(), "guest", userID, args...)
	if err != nil {
		t.Fatal(err)
	}
	if cmd.Path != "/usr/local/bin/runsc" || !slices.Equal(cmd.Env, []string{"PATH=/usr/sbin:/usr/bin:/sbin:/bin"}) || cmd.Stdin != nil || cmd.Stdout != nil {
		t.Fatal("unexpected runsc process environment")
	}
	tail := append([]string{"/bin/bash", "-ec", script, "--", "command", hash}, args...)
	if !slices.Equal(cmd.Args[len(cmd.Args)-len(tail):], tail) || slices.Contains(cmd.Args, userID) {
		t.Fatal("user identity or command is not isolated from the script")
	}
	var caps []string
	for _, arg := range cmd.Args {
		if strings.HasPrefix(arg, "--cap=") {
			caps = append(caps, strings.TrimPrefix(arg, "--cap=CAP_"))
		}
	}
	if !slices.Equal(caps, []string{"SYS_ADMIN", "NET_ADMIN", "NET_BIND_SERVICE", "SETPCAP", "SETUID", "SETGID", "DAC_OVERRIDE", "CHOWN", "FOWNER"}) {
		t.Fatal(caps)
	}
	for _, action := range []string{"restore", "snapshot"} {
		hook, err := build(t.Context(), "guest", action, "")
		if err != nil || !slices.Equal(hook.Args[len(hook.Args)-2:], []string{"--", action}) {
			t.Fatal(action, err)
		}
	}
	ensure, err := build(t.Context(), "guest", "ensure", userID, "dev")
	if err != nil || !slices.Equal(ensure.Args[len(ensure.Args)-4:], []string{"--", "ensure", hash, "dev"}) {
		t.Fatal(err)
	}
}

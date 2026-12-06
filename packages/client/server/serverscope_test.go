package server_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"connectrpc.com/connect"

	"github.com/xlsft/harness/packages/client/bootstrap"
	"github.com/xlsft/harness/packages/client/config"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	fg "github.com/xlsft/harness/packages/client/internal/fakegateway"
	"github.com/xlsft/harness/packages/client/server"
	"github.com/xlsft/harness/packages/client/session"
)

// writeListedTranscript writes the one-line transcript of a chat from another client version (or server).
func writeListedTranscript(t *testing.T, cwd, id string, mod time.Time) string {
	t.Helper()
	path := session.Store{Root: config.ProjectsDir()}.Path(cwd, id)
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	entry := session.Entry{
		SessionID: id, Cwd: cwd, Type: session.TypeUser, UUID: "u-" + id,
		Timestamp: mod.UTC().Format(time.RFC3339), Message: session.UserText("hello from " + id),
	}
	line, err := json.Marshal(entry)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, append(line, '\n'), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, mod, mod); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestSessionsAreScopedToTheSignedInServer(t *testing.T) {
	var srv *server.Server
	h := startHarnessSrv(t, fg.Sequence(), nil, func(o *bootstrap.Options) {
		o.ServerURL = "https://work.example"
	}, func(s *server.Server) { srv = s })

	work, _ := h.create(&agentv1.CreateSessionRequest{})
	if got := session.ReadServerBindings(config.Home())[work]; got != "https://work.example" {
		t.Fatalf("new session bound to %q", got)
	}

	// A chat from before sessions recorded their server, and one recorded as another server's.
	oldID := "0b5a2c1e-1111-4222-8333-444455556666"
	hobbyID := "1c6b3d2f-2222-4333-8444-555566667777"
	writeListedTranscript(t, h.proj, oldID, time.Now().Add(time.Minute))
	writeListedTranscript(t, h.proj, hobbyID, time.Now().Add(2*time.Minute))
	if _, err := session.BindServer(config.Home(), hobbyID, "https://hobby.example"); err != nil {
		t.Fatal(err)
	}

	listed := func() map[string]bool {
		resp, err := h.client.ListSessions(h.ctx, connect.NewRequest(&agentv1.ListSessionsRequest{}))
		if err != nil {
			t.Fatal(err)
		}
		got := map[string]bool{}
		for _, s := range resp.Msg.Sessions {
			got[s.Id] = true
		}
		return got
	}

	got := listed()
	if !got[work] || !got[oldID] || got[hobbyID] {
		t.Fatalf("work server listed %v", got)
	}
	// The unbound chat was migrated to the server it was first listed on.
	if b := session.ReadServerBindings(config.Home())[oldID]; b != "https://work.example" {
		t.Fatalf("old session bound to %q", b)
	}

	// Signing in to the other server shows only its chats; the transcript being local changes nothing.
	srv.Base.ServerURL = "https://hobby.example"
	got = listed()
	if !got[hobbyID] || got[work] || got[oldID] {
		t.Fatalf("hobby server listed %v", got)
	}
}

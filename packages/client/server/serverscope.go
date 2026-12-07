package server

import (
	"path/filepath"
	"strings"

	"github.com/xlsft/harness/packages/client/config"
	"github.com/xlsft/harness/packages/client/session"
)

// Sessions are local, but the chats shown belong to the harness server signed in to: work on one server and a
// hobby on another stay apart even when both transcripts sit in the same HARNESS_HOME. A transcript with no binding
// (from a version before this split) is claimed by the first server this client lists sessions for, so nothing
// disappears on upgrade.

// serverScope is the harness server local sessions are shown for; "" means no server is known (every local session
// shows).
func (s *Server) serverScope() string {
	if scope := session.NormalizeServer(s.Base.ServerURL); scope != "" {
		return scope
	}
	return session.NormalizeServer(s.CoreURL)
}

// sessionBindings returns the recorded server of each session, after binding the transcripts that predate server
// scoping to scope (once per scope in this process). Without a scope it returns nil.
func (s *Server) sessionBindings(scope string) map[string]string {
	if scope == "" {
		return nil
	}
	if _, done := s.scopeMigrated.LoadOrStore(scope, struct{}{}); !done {
		bindings, n, err := session.BindUnboundSessions(config.Home(), scope, localSessionIDs())
		if err != nil {
			// Nothing was written: try again on the next list.
			s.scopeMigrated.Delete(scope)
			s.log().Warn("session server bindings not written", "err", err)
			return bindings
		}
		if n > 0 {
			s.log().Info("sessions assigned to this server", "server", scope, "sessions", n)
		}
	}
	return session.ReadServerBindings(config.Home())
}

// localSessionIDs returns the ids of every local transcript in the projects directory.
func localSessionIDs() []string {
	files, _ := filepath.Glob(filepath.Join(config.ProjectsDir(), "*", "*.jsonl"))
	ids := make([]string, 0, len(files))
	for _, f := range files {
		if id := strings.TrimSuffix(filepath.Base(f), ".jsonl"); id != "" {
			ids = append(ids, id)
		}
	}
	return ids
}

// sessionInScope says whether a local session belongs to the server being listed. A transcript without a binding is
// shown and bound by the migration; without a server scope every local session shows.
func sessionInScope(bindings map[string]string, id, scope string) bool {
	if scope == "" {
		return true
	}
	bound := bindings[id]
	return bound == "" || bound == scope
}

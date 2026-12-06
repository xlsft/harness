package session

import (
	"bufio"
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"strings"
)

// A session belongs to the harness server it was created on (or first seen with). Transcripts are shared by every
// account signed in on this machine, so the binding is kept beside them instead of inside the transcript: a chat
// from a work server never shows on a hobby server, even though both live in the same HARNESS_HOME.
//
// The file is append-only JSONL, one binding per line, last one wins. That keeps a session created by another
// process from making this one lose bindings it wrote at the same time.

const serverBindingsFile = "session-servers.jsonl"

type serverBindingEntry struct {
	SessionID string `json:"sessionId"`
	Server    string `json:"server"`
}

// ServerBindingsPath is the file where sessions record their harness server.
func ServerBindingsPath(root string) string { return filepath.Join(root, serverBindingsFile) }

// NormalizeServer makes the spellings of one server URL compare equal: case in the scheme and host, and a trailing
// slash, do not make another server.
func NormalizeServer(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return strings.TrimRight(raw, "/")
	}
	u.Scheme = strings.ToLower(u.Scheme)
	u.Host = strings.ToLower(u.Host)
	u.Path = strings.TrimRight(u.Path, "/")
	u.Fragment = ""
	return u.String()
}

// ReadServerBindings returns the recorded server of each session, by session id. A missing file is no bindings.
func ReadServerBindings(root string) map[string]string {
	out := map[string]string{}
	f, err := os.Open(ServerBindingsPath(root))
	if err != nil {
		return out
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		var e serverBindingEntry
		if json.Unmarshal(sc.Bytes(), &e) != nil || e.SessionID == "" || e.Server == "" {
			continue
		}
		out[e.SessionID] = NormalizeServer(e.Server)
	}
	return out
}

// BindServer records the server of a session that has no binding yet, so an old chat is claimed by the first server
// this client signs in to. A session already bound stays where it is. It reports whether it wrote.
func BindServer(root, sessionID, server string) (bool, error) {
	sessionID = strings.TrimSpace(sessionID)
	server = NormalizeServer(server)
	if sessionID == "" || server == "" || ReadServerBindings(root)[sessionID] != "" {
		return false, nil
	}
	return true, appendServerBindings(root, []serverBindingEntry{{SessionID: sessionID, Server: server}})
}

// BindUnboundSessions binds every id without a server to server and returns the bindings after the write, with how
// many were added. It is the migration of transcripts from versions that kept no server binding.
func BindUnboundSessions(root, server string, sessionIDs []string) (map[string]string, int, error) {
	bindings := ReadServerBindings(root)
	server = NormalizeServer(server)
	if server == "" {
		return bindings, 0, nil
	}
	var add []serverBindingEntry
	seen := map[string]bool{}
	for _, id := range sessionIDs {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] || bindings[id] != "" {
			continue
		}
		seen[id] = true
		add = append(add, serverBindingEntry{SessionID: id, Server: server})
	}
	if len(add) == 0 {
		return bindings, 0, nil
	}
	if err := appendServerBindings(root, add); err != nil {
		return bindings, 0, err
	}
	for _, e := range add {
		bindings[e.SessionID] = e.Server
	}
	return bindings, len(add), nil
}

func appendServerBindings(root string, entries []serverBindingEntry) error {
	if len(entries) == 0 {
		return nil
	}
	if err := os.MkdirAll(root, 0o700); err != nil {
		return err
	}
	f, err := os.OpenFile(ServerBindingsPath(root), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	var buf strings.Builder
	enc := json.NewEncoder(&buf)
	for _, e := range entries {
		if err := enc.Encode(e); err != nil {
			return err
		}
	}
	_, err = f.WriteString(buf.String())
	return err
}

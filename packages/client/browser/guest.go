package browser

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"time"

	"github.com/xlsft/harness/packages/client/tools"
)

// GuestBridge is the private SSH reverse endpoint supplied at guest agent launch.
type GuestBridge struct {
	Endpoint string
	Token    string
}

type guestCall struct {
	SessionID string
	Tool      string
	Call      tools.Call
	Hints     bool
}

type guestTool struct {
	tools.Tool
	bridge *GuestBridge
}

func (t *guestTool) invoke(ctx context.Context, env *tools.Env, call tools.Call, hints bool, result any) error {
	endpoint, err := url.Parse(t.bridge.Endpoint)
	if err != nil || endpoint.Scheme != "http" || endpoint.Hostname() != "127.0.0.1" || endpoint.User != nil || t.bridge.Token == "" || env == nil || env.SessionID == "" {
		return ErrNotFound
	}
	data, err := json.Marshal(guestCall{SessionID: env.SessionID, Tool: t.Name(), Call: call, Hints: hints})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, t.bridge.Endpoint, bytes.NewReader(data))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+t.bridge.Token)
	client := &http.Client{Timeout: 2 * time.Minute, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return errors.New("cloud browser access denied")
	}
	return json.NewDecoder(io.LimitReader(res.Body, 32<<20)).Decode(result)
}

func (t *guestTool) Run(ctx context.Context, env *tools.Env, call tools.Call) tools.Result {
	if t.Name() == ToolRecord {
		return tools.ErrorResult("Recording is unavailable in cloud sessions")
	}
	var result tools.Result
	if err := t.invoke(ctx, env, call, false, &result); err != nil {
		return errResult(err)
	}
	return result
}

func (t *guestTool) PermissionHints(ctx context.Context, env *tools.Env, call tools.Call) tools.PermissionHints {
	if _, ok := t.Tool.(tools.PermissionHinter); !ok {
		return tools.PermissionHints{}
	}
	var hints tools.PermissionHints
	if err := t.invoke(ctx, env, call, true, &hints); err != nil {
		return tools.PermissionHints{Sensitive: "Cloud browser permission check unavailable"}
	}
	return hints
}

// CloudHandler serves only browser tools for an authenticated tunnel. The local
// client revalidates the session binding even for reads and permission hints.
func (m *Manager) CloudHandler(allowed func(context.Context, string) bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in guestCall
		if r.Method != http.MethodPost || json.NewDecoder(http.MaxBytesReader(w, r.Body, 2<<20)).Decode(&in) != nil || !sessionIDPattern.MatchString(in.SessionID) || in.Tool == ToolRecord || !allowed(r.Context(), in.SessionID) {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		b, err := m.CloudSession(in.SessionID)
		if err != nil {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		env := &tools.Env{SessionID: in.SessionID}
		for _, tool := range browserTools(toolBase{m: m, bound: b}) {
			if tool.Name() != in.Tool {
				continue
			}
			w.Header().Set("Content-Type", "application/json")
			if in.Hints {
				var hints tools.PermissionHints
				if h, ok := tool.(tools.PermissionHinter); ok {
					hints = h.PermissionHints(r.Context(), env, in.Call)
				}
				_ = json.NewEncoder(w).Encode(hints)
				return
			}
			_ = json.NewEncoder(w).Encode(tool.Run(r.Context(), env, in.Call))
			return
		}
		w.WriteHeader(http.StatusForbidden)
	})
}

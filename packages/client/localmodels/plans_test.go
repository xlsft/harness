package localmodels

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/xlsft/harness/packages/client/llm"
	"golang.org/x/oauth2"
)

func testPlans(t *testing.T, handler func(*http.Request) string) *Router {
	t.Helper()
	t.Setenv("HARNESS_HOME", t.TempDir())
	t.Setenv("HARNESS_KEYRING", "0")
	t.Setenv("HARNESS_NO_LOCAL_MODELS", "")
	t.Setenv("HARNESS_HF_CLIENT_ID", "")
	old := planHTTP
	t.Cleanup(func() { planHTTP = old })
	planHTTP = &http.Client{Transport: planTransport(func(req *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"application/json"}}, Body: io.NopCloser(strings.NewReader(handler(req)))}, nil
	})}
	r := WrapPersonal(&fakeCore{}, "https://harness.example", "user").(*Router)
	r.Local = newTestRegistry(t)
	r.Plan.registry = r.Local
	return r
}

func TestPlanKeysAreIsolated(t *testing.T) {
	ctx := t.Context()
	var base, key string
	r := testPlans(t, func(req *http.Request) string {
		if req.Header.Get("Authorization") != "Bearer "+key {
			t.Fatal("wrong credential")
		}
		switch req.URL.String() {
		case "https://huggingface.co/api/whoami-v2":
			return "{}"
		case base + "/models":
			return `{"data":[{"id":"MiniMax-M3","context_length":8192,"reasoning":{"supported_efforts":["xhigh","low"],"default_effort":"low"}}]}`
		case base + "/chat/completions":
			var body oaRequest
			if json.NewDecoder(req.Body).Decode(&body) != nil || body.Effort != "xhigh" || body.Model != "MiniMax-M3" || !body.Stream || len(body.Tools) != 1 {
				t.Fatal("invalid chat payload")
			}
			return "data: " + `{"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}` + "\n\ndata: [DONE]\n\n"
		default:
			t.Fatalf("unexpected destination: %s", req.URL)
		}
		return ""
	})
	for _, plan := range plans {
		base, key = plan.base, "sk-cp-"+plan.id
		if err := r.Plan.ConnectPlan(ctx, plan.id, &key, nil); err != nil {
			t.Fatal(plan.id, err)
		}
	}
	other := WrapPersonal(&fakeCore{}, "https://harness.example", "other").(*Router)
	statuses, err := other.Plan.Plans()
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range statuses {
		if s.Connected {
			t.Fatalf("shared %s", s.ID)
		}
	}
	for _, plan := range plans {
		base, key = plan.base, "sk-cp-"+plan.id
		req := &llm.Request{Effort: "xhigh", Model: ModelID(plan.id, "MiniMax-M3"), Tools: []llm.ToolDef{bashTool}}
		resp := collect(t, r, req)
		if len(resp.Message.Content) != 1 || resp.Message.Content[0].Text != "ok" {
			t.Fatalf("empty response from %s", plan.id)
		}
		if err := r.Plan.DisconnectPlan(ctx, plan.id); err != nil {
			t.Fatal(err)
		}
		if _, err := r.Stream(ctx, req); err == nil {
			t.Fatal("disconnected plan still works")
		}
	}
}

func TestPlanRestrictions(t *testing.T) {
	r := testPlans(t, func(*http.Request) string { t.Fatal("unexpected network request"); return "" })
	r.Local.SetPlanPolicy(func(names ...string) bool { return names[0] == "minimax-plan" })
	for _, id := range []string{"../chatgpt", "kimi-code", "minimax-plan", "huggingface"} {
		if err := r.Plan.ConnectPlan(t.Context(), id, new("standard-key"), nil); err == nil {
			t.Errorf("accepted %s", id)
		}
	}
	if _, err := r.Stream(t.Context(), &llm.Request{Model: "local:kimi-code/test"}); !errors.Is(err, ErrDisabledByPolicy) {
		t.Fatal(err)
	}
	if huggingFaceClient("http://localhost:3000") != "" {
		t.Fatal("advertised a private client ID")
	}
}

func TestHuggingFaceBrowserAndRefresh(t *testing.T) {
	var q url.Values
	r := testPlans(t, func(req *http.Request) string {
		switch req.URL.String() {
		case hfIssuer + "/oauth/token":
			if req.FormValue("client_id") != "https://harness.example/.well-known/oauth-cimd" {
				t.Fatal("wrong client")
			}
			if req.FormValue("grant_type") == "refresh_token" {
				if req.FormValue("refresh_token") != "renew" {
					t.Fatal("missing refresh token")
				}
				return `{"access_token":"second","expires_in":3600}`
			}
			if req.FormValue("redirect_uri") != q.Get("redirect_uri") || oauth2.S256ChallengeFromVerifier(req.FormValue("code_verifier")) != q.Get("code_challenge") {
				t.Fatal("invalid PKCE")
			}
			return `{"access_token":"first","refresh_token":"renew","scope":"inference-api","expires_in":20}`
		case "https://router.huggingface.co/v1/models":
			if req.Header.Get("Authorization") != "Bearer first" {
				t.Fatal("missing token")
			}
			return `{"data":[{"id":"org/model"}]}`
		case "https://router.huggingface.co/v1/chat/completions":
			if req.Header.Get("Authorization") != "Bearer second" {
				t.Fatal("no refresh")
			}
			return "data: [DONE]\n"
		default:
			t.Fatal(req.URL)
		}
		return ""
	})
	err := r.Plan.ConnectPlan(t.Context(), huggingFace, nil, func(raw string) error {
		u, err := url.Parse(raw)
		if err != nil {
			return err
		}
		q = u.Query()
		if u.Host != "huggingface.co" || !strings.Contains(q.Get("scope"), "inference-api") {
			return fmt.Errorf("wrong OAuth request")
		}
		res, err := http.Get(q.Get("redirect_uri") + "?code=grant&state=" + q.Get("state"))
		if err != nil {
			return err
		}
		res.Body.Close()
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	collect(t, r, &llm.Request{Model: "local:huggingface/org/model"})
}

func TestPlanReasoningReplay(t *testing.T) {
	req := &llm.Request{Messages: []llm.Message{{Role: llm.RoleAssistant, Content: []llm.ContentBlock{
		{Type: llm.BlockThinking, Thinking: "prior step"},
		{Type: llm.BlockToolUse, ID: "call", Name: "Bash", Input: json.RawMessage("{}")},
	}}}}
	if buildOpenAIRequest(req, Model{}, true, true).Messages[0].Reasoning != "prior step" {
		t.Fatal("lost reasoning for interleaved tool calls")
	}
	if buildOpenAIRequest(req, Model{}, true, false).Messages[0].Reasoning != "" {
		t.Fatal("unexpected reasoning on a standard endpoint")
	}
}

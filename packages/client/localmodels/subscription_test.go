package localmodels

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"
	"github.com/go-jose/go-jose/v4/jwt"
	"github.com/google/uuid"
	"github.com/xlsft/harness/packages/client/gateway"
	authv1 "github.com/xlsft/harness/packages/client/gen/harness/auth/v1"
	"github.com/xlsft/harness/packages/client/llm"
	"golang.org/x/oauth2"
)

type planTransport func(*http.Request) (*http.Response, error)

func (f planTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestChatGPTHostUpgrade(t *testing.T) {
	t.Setenv("HARNESS_HOME", t.TempDir())
	p := WrapPersonal(&fakeCore{}, "https://server", "owner").(*Router).Plan
	const host = "6d06c086-21eb-4bef-89a0-d59267438117"
	if err := p.update(t.Context(), func(reg *registration) error {
		reg.Host, reg.Client, reg.Subject = host, "issued", "owner"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		reg, err := p.prepare(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		if reg.Host != "urn:uuid:"+host || reg.Client != "issued" || reg.Subject != "owner" {
			t.Fatal("host upgrade did not preserve the registration")
		}
	}
	saved, err := p.metadata()
	if err != nil || saved.Host != "urn:uuid:"+host {
		t.Fatal("host URN was not persisted")
	}
}

func TestPersonalChatGPT(t *testing.T) {
	t.Setenv("HARNESS_HOME", t.TempDir())
	t.Setenv("HARNESS_KEYRING", "0")
	t.Setenv("HARNESS_NO_LOCAL_MODELS", "")
	ctx := t.Context()
	r := WrapPersonal(&fakeCore{}, "https://server", "owner").(*Router)
	p := r.Plan
	r.Local = newTestRegistry(t)
	p.registry = r.Local
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	signer, err := jose.NewSigner(jose.SigningKey{Algorithm: jose.RS256, Key: key}, nil)
	if err != nil {
		t.Fatal(err)
	}
	var query url.Values
	original := planHTTP
	defer func() { planHTTP = original }()
	refreshed := 0
	planHTTP = &http.Client{Transport: planTransport(func(req *http.Request) (*http.Response, error) {
		var data string
		switch req.URL.String() {
		case issuer + "/.well-known/openid-configuration":
			data = fmt.Sprintf(`{"issuer":%q,"jwks_uri":%q}`, issuer, issuer+"/keys")
		case issuer + "/keys":
			encoded, _ := json.Marshal(jose.JSONWebKeySet{Keys: []jose.JSONWebKey{{Key: &key.PublicKey, Algorithm: "RS256", Use: "sig"}}})
			data = string(encoded)
		case issuer + "/api/accounts/oauth/token":
			if req.FormValue("resource") != resource || req.FormValue("client_id") != "issued" {
				t.Error("incorrect exchange")
			}
			if req.FormValue("grant_type") == "refresh_token" {
				refreshed++
				if req.FormValue("refresh_token") != "refresh" {
					t.Error("missing refresh token")
				}
				data = `{"access_token":"next","refresh_token":"rotated","expires_in":3600}`
				break
			}
			if req.FormValue("code") != "test" || req.FormValue("redirect_uri") != query.Get("redirect_uri") || oauth2.S256ChallengeFromVerifier(req.FormValue("code_verifier")) != query.Get("code_challenge") {
				t.Error("invalid PKCE exchange")
			}
			id, err := jwt.Signed(signer).Claims(map[string]any{"iss": issuer, "aud": "issued", "sub": "person", "exp": time.Now().Add(time.Hour).Unix(), "nonce": query.Get("nonce")}).Serialize()
			if err != nil {
				return nil, err
			}
			data = fmt.Sprintf(`{"access_token":"initial","refresh_token":"refresh","expires_in":30,"id_token":%q,"scope":"resource.invoke chatgpt.tokens.use.direct"}`, id)
		case resource + "/models":
			if req.Header.Get("Authorization") != "Bearer initial" {
				t.Error("wrong model authorization")
			}
			data = `{"models":[{"slug":"hidden"},{"slug":"visible","display_name":"Test","visibility":"list","supported_reasoning_levels":[{"effort":"max"},{"effort":"minimal"},{"effort":"low"},{"effort":"low"}],"default_reasoning_level":"max"}]}`
		case resource + "/responses":
			var body map[string]any
			if json.NewDecoder(req.Body).Decode(&body) != nil || body["reasoning"].(map[string]any)["effort"] != "max" || body["store"] != false || body["stream"] != true || body["model"] != "visible" || req.Header.Get("Authorization") != "Bearer next" {
				t.Error("incorrect inference request")
			}
			data = `data: {"type":"response.created","response":{"id":"r"}}

data: {"type":"response.output_text.delta","delta":"ready"}

data: {"type":"response.output_item.done","output_index":1,"item":{"type":"function_call","name":"Bash","call_id":"call_1","arguments":"{}"}}

data: {"type":"response.completed","response":{"usage":{"input_tokens":15,"input_tokens_details":{"cached_tokens":5},"output_tokens":4}}}
`
		case issuer + "/api/accounts/oauth/revoke":
			if req.FormValue("token") != "rotated" {
				t.Error("wrong token revoked")
			}
		default:
			return nil, errors.New("unexpected endpoint")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data)), Header: http.Header{"Content-Type": {"application/json"}}}, nil
	})}
	const logo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
	branded := p.WithCallbackBranding(func(context.Context) *authv1.ServerBranding {
		return &authv1.ServerBranding{Name: "A & B", LightLongLogo: logo, DarkShortLogo: logo, LogoHeight: 22}
	}, "scheme=light&accent=%23abcdef")
	err = branded.Connect(ctx, func(raw string) error {
		u, err := url.Parse(raw)
		if err != nil {
			return err
		}
		query = u.Query()
		host := query.Get("ext_agent_host_id")
		id, err := uuid.Parse(host)
		if err != nil || id.Version() != 4 || host != id.URN() {
			t.Fatal("expected a UUIDv4 URN for ext_agent_host_id")
		}
		if query.Get("client_id") != dynamicClient || query.Get("nonce") == "" {
			t.Fatal("invalid registration")
		}
		for _, state := range []string{"bad", query.Get("state")} {
			res, err := http.Get(query.Get("redirect_uri") + "?client_id=issued&code=test&state=" + state)
			if err != nil {
				return err
			}
			body, err := io.ReadAll(res.Body)
			res.Body.Close()
			if err != nil {
				return err
			}
			page := string(body)
			if state == "bad" {
				if strings.Contains(page, "harness://") {
					t.Fatal("invalid state launched the desktop app")
				}
			} else {
				if res.Header.Get("Content-Type") != "text/html; charset=utf-8" || res.Header.Get("Cache-Control") != "no-store" || res.Header.Get("Referrer-Policy") != "no-referrer" {
					t.Fatal("missing callback page protections")
				}
				if !strings.Contains(res.Header.Get("Content-Security-Policy"), "img-src data:") || strings.Count(html.UnescapeString(page), logo) != 2 || !strings.Contains(page, "accent=%23abcdef") {
					t.Fatal("expected inline logos for both color schemes")
				}
				for _, part := range []string{`alt="A &amp; B"`, "height: 22px", `href="harness://focus"`, "history.replaceState", "document.getElementById('open').click()", "</html>"} {
					if !strings.Contains(page, part) {
						t.Fatalf("missing callback page element %q", part)
					}
				}
				if strings.Contains(page, state) || strings.Contains(page, "code=test") || strings.Contains(page, "Sign-in incomplete") {
					t.Fatal("unexpected authorization details in the callback page")
				}
			}
			if (res.StatusCode == 200) != (state != "bad") {
				t.Error("incorrect state validation")
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(p.catalog()) != 1 {
		t.Fatal("expected only visible models")
	}
	for _, other := range []*Router{WrapPersonal(&fakeCore{}, "https://server", "another").(*Router), WrapPersonal(&fakeCore{}, "https://other", "owner").(*Router)} {
		if len(other.Plan.catalog()) != 0 {
			t.Fatal("shared account")
		}
	}
	entry := CatalogEntry(p.catalog()[0])
	if strings.Join(entry.Capabilities.Effort, ",") != "low,max" || entry.StartingEffort() != "max" {
		t.Fatalf("unexpected effort: %+v", entry.Capabilities)
	}
	req := &llm.Request{Effort: entry.StartingEffort(), Model: "local:chatgpt/visible", Tools: []llm.ToolDef{bashTool}}
	resp := collect(t, r, req)
	if resp.StopReason != "tool_use" || len(resp.Message.Content) != 2 || resp.Message.Content[1].ID != "call_1" || resp.Usage.InputTokens != 10 || refreshed != 1 {
		t.Fatalf("response: %+v", resp)
	}
	p.registry.SetSubscriptionDisabled(true)
	if _, err := r.Stream(ctx, req); !errors.Is(err, ErrDisabledByPolicy) {
		t.Fatal("policy bypass")
	}
	if ok, err := p.Disconnect(ctx); !ok || err != nil {
		t.Fatalf("disconnect: %v", err)
	}
	reg, err := p.load()
	if err != nil || reg.Credentials != (tokens{}) || reg.Client != "issued" || reg.Host != query.Get("ext_agent_host_id") || len(reg.Models) > 0 {
		t.Fatal("sign-out did not clear session")
	}
	info, err := os.Stat(p.path)
	if err != nil || info.Mode().Perm()&0077 != 0 {
		t.Fatal("credential permissions")
	}
}

func TestIncompleteChatGPT(t *testing.T) {
	for _, data := range []string{`{"type":"response.output_text.delta","delta":"partial"}`, `{"type":"response.incomplete"}`, `{"type":"response.failed","response":{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}}`} {
		stream := responsesStream(io.NopCloser(strings.NewReader("data: "+data+"\n")), "test")
		if _, _, err := gateway.Collect(stream, nil); err == nil {
			t.Errorf("accepted %s", data)
		} else if strings.Contains(data, "usage_limit_exceeded") {
			var quota *llm.APIError
			if !errors.As(err, &quota) || quota.Retryable() {
				t.Errorf("plan limit must stop retries: %v", err)
			}
		}
	}
}

func TestChatGPTRejectsMissingGrant(t *testing.T) {
	old := planHTTP
	defer func() { planHTTP = old }()
	planHTTP = &http.Client{Transport: planTransport(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"access_token":"test","refresh_token":"abc","scope":"openid","expires_in":1200}`))}, nil
	})}
	reg := registration{}
	if reg.exchange(context.Background(), url.Values{}) == nil || reg.Credentials.Access != "" {
		t.Fatal("accepted identity-only grant")
	}
}

func TestCallbackBrandFallback(t *testing.T) {
	b := resolveBrand(&authv1.ServerBranding{DarkLongLogo: "https://example.com/logo", LightShortLogo: "data:image/svg+xml;base64,YQ==", LogoDataUrl: "data:image/png;base64,YQ=="})
	for _, logo := range b.Logos {
		if logo.Long || logo.Image != "data:image/png;base64,YQ==" {
			t.Fatal("expected only the legacy inline logo")
		}
	}
	if fallback := resolveBrand(nil); fallback.Height != 16 || fallback.Logos["dark"].Image != "" {
		t.Fatal("missing default branding")
	}
}

func TestCallbackTheme(t *testing.T) {
	for _, mode := range []string{"light", "dark"} {
		raw, err := os.ReadFile("../../legacy/web/app/themes/xlsft-" + mode + ".json")
		if err != nil {
			t.Fatal(err)
		}
		var theme struct{ Tokens map[string]string }
		if err := json.Unmarshal(raw, &theme); err != nil {
			t.Fatal(err)
		}
		for _, key := range []string{"ground", "surface", "line", "strong", "text", "accent", "accent-hover"} {
			if !strings.Contains(callbackHTML, "--"+key+": "+theme.Tokens[key]+";") {
				t.Errorf("callback differs from %s theme for %s", mode, key)
			}
		}
	}
}

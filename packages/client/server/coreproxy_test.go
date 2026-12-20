package server

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/xlsft/harness/packages/client/bootstrap"
	commonv1 "github.com/xlsft/harness/packages/client/gen/harness/common/v1"
	syncv1 "github.com/xlsft/harness/packages/client/gen/harness/sync/v1"
	"github.com/xlsft/harness/packages/client/syncclient"
	"github.com/xlsft/harness/packages/client/syncclient/synctest"
)

type proxyTokens struct {
	mu        sync.Mutex
	token     string
	refreshed int
}

func (t *proxyTokens) Token(context.Context) (string, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.token, nil
}

func (t *proxyTokens) Refresh(context.Context) (string, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.refreshed++
	t.token = "hat_fresh"
	return t.token, nil
}

func TestCoreProxyForwardsProviderServiceWithServerCredentials(t *testing.T) {
	var seen []*http.Request
	var bodies []string
	core := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		seen = append(seen, r.Clone(context.Background()))
		bodies = append(bodies, string(b))
		if r.Header.Get("Authorization") != "Bearer hat_fresh" {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = io.WriteString(w, `{"code":"unauthenticated"}`)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Set-Cookie", "x=y")
		_, _ = io.WriteString(w, `{"canManageGlobal":true}`)
	}))
	defer core.Close()

	tokens := &proxyTokens{token: "hat_stale"}
	s := New(bootstrap.Options{})
	defer s.Close()
	s.Core = &CoreProxy{URL: core.URL, HTTP: core.Client(), Tokens: tokens}
	mux := s.mux()

	req := httptest.NewRequest(http.MethodPost, "/harness.llm.v1.ProviderService/ListProviders", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Connect-Protocol-Version", "1")
	req.Header.Set("Authorization", "Bearer local-agent-token")
	req.Header.Set("Cookie", "session=abc")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "canManageGlobal") {
		t.Fatalf("status %d body %s", rec.Code, rec.Body.String())
	}
	if tokens.refreshed != 1 || len(seen) != 2 {
		t.Fatalf("want one refresh and a retry, got refreshed=%d calls=%d", tokens.refreshed, len(seen))
	}
	for _, r := range seen {
		if strings.Contains(r.Header.Get("Authorization"), "local-agent-token") || r.Header.Get("Cookie") != "" {
			t.Fatalf("frontend credentials leaked to the server: %v", r.Header)
		}
		if r.URL.Path != "/harness.llm.v1.ProviderService/ListProviders" || r.Header.Get("Connect-Protocol-Version") != "1" {
			t.Fatalf("bad forward: %s %v", r.URL.Path, r.Header)
		}
	}
	if bodies[1] != `{}` {
		t.Fatalf("body %q", bodies[1])
	}
	if rec.Header().Get("Set-Cookie") != "" {
		t.Fatal("server cookies must not reach the frontend")
	}
}

func TestCoreProxyRefusesOtherServicesAndStreams(t *testing.T) {
	calls := 0
	core := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { calls++ }))
	defer core.Close()
	s := New(bootstrap.Options{})
	defer s.Close()
	s.Core = &CoreProxy{URL: core.URL, HTTP: core.Client(), Tokens: &proxyTokens{token: "hat_x"}}
	mux := s.mux()

	for _, c := range []struct{ path, ct string }{
		{"/harness.llm.v1.GatewayService/ListModels", "application/json"},
		{"/harness.auth.v1.DeviceAuthService/RefreshAccessToken", "application/json"},
		{"/harness.auth.v1.DeviceAuthService/PollDeviceAuth", "application/json"},
		{"/harness.auth.v1.DeviceAuthService/Logout", "application/json"},
		{"/harness.llm.v1.ProviderService/ListProviders", "application/connect+json"},
		{"/harness.cloud.v1.CloudService/WatchInstances", "application/json"},
		{"/harness.cloud.v1.CloudService/GetCatalog", "application/connect+proto"},
		{"/harness.cloud.v1.CloudService/WatchOther", "application/connect+json"},
	} {
		req := httptest.NewRequest(http.MethodPost, c.path, strings.NewReader(`{}`))
		req.Header.Set("Content-Type", c.ct)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code == http.StatusOK {
			t.Errorf("%s (%s) was forwarded", c.path, c.ct)
		}
	}
	if calls != 0 {
		t.Fatalf("server got %d calls", calls)
	}
}

func TestCoreProxyForwardsAdminAndUsageServices(t *testing.T) {
	var path, auth string
	core := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path, auth = r.URL.Path, r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{}`)
	}))
	defer core.Close()
	s := New(bootstrap.Options{})
	defer s.Close()
	s.Core = &CoreProxy{URL: core.URL, HTTP: core.Client(), Tokens: &proxyTokens{token: "hat_admin"}}

	for _, p := range []string{
		"/harness.auth.v1.AdminService/ListUsers",
		"/harness.apps.v1.ChatAppService/ListApps",
		"/harness.llm.v1.UsageService/GetMyUsage",
		"/harness.llm.v1.UsageService/GetUsage",
		"/harness.auth.v1.AuditService/ListAuditEvents",
		"/harness.auth.v1.BillingService/GetQuotas",
		"/harness.auth.v1.DirectoryService/GetMyAccess",
		"/harness.cloud.v1.CloudService/GetCatalog",
		"/harness.auth.v1.RoleService/ListRoles",
		"/harness.auth.v1.RoleService/ListPermissions",
		"/harness.auth.v1.MfaService/GetMfaStatus",
		"/harness.auth.v1.PolicyService/GetManagedPolicy",
		"/harness.auth.v1.SsoService/ListSsoProviders",
	} {
		path, auth = "", ""
		req := httptest.NewRequest(http.MethodPost, p, strings.NewReader(`{}`))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		s.mux().ServeHTTP(rec, req)
		if rec.Code != http.StatusOK || path != p || auth != "Bearer hat_admin" {
			t.Fatalf("%s: status %d path %q auth %q", p, rec.Code, path, auth)
		}
	}
}

func TestCoreProxyForwardsAccountMethods(t *testing.T) {
	var paths []string
	core := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer hat_me" {
			t.Errorf("auth %q", r.Header.Get("Authorization"))
		}
		paths = append(paths, r.URL.Path)
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{}`)
	}))
	defer core.Close()
	s := New(bootstrap.Options{})
	defer s.Close()
	s.Core = &CoreProxy{URL: core.URL, HTTP: core.Client(), Tokens: &proxyTokens{token: "hat_me"}}
	mux := s.mux()

	for _, m := range []string{"GetMe", "UpdateMe", "ChangePassword", "ListDevices", "RevokeDevice"} {
		path := "/harness.auth.v1.DeviceAuthService/" + m
		req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(`{}`))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Errorf("%s: status %d body %s", m, rec.Code, rec.Body.String())
		}
	}
	if len(paths) != 5 {
		t.Fatalf("server got %v", paths)
	}
}

func TestCoreProxyRejectsUnrelatedSyncDocuments(t *testing.T) {
	proxy := &CoreProxy{URL: "http://unused.invalid", HTTP: http.DefaultClient, Tokens: &proxyTokens{}}
	mux := http.NewServeMux()
	proxy.register(mux)
	for _, sample := range []struct{ method, body string }{
		{"ListChanges", "{}"},
		{"ListChanges", `{"kinds":[7,3]}`},
		{"PutDocument", `{"ref":{"kind":3},"baseVersion":"0"}`},
		{"PutDocument", `{"ref":{"kind":7}}`},
		{"DeleteDocument", `{"id":"doc_1"}`},
	} {
		req := httptest.NewRequest(http.MethodPost, "/harness.sync.v1.SyncService/"+sample.method, strings.NewReader(sample.body))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Errorf("%s %s: %d %s", sample.method, sample.body, rec.Code, rec.Body)
		}
	}
}

func TestStyleProxyRoundTrip(t *testing.T) {
	core := synctest.New().Start()
	defer core.Close()
	proxy := &CoreProxy{URL: core.URL, HTTP: core.Client(), Tokens: &proxyTokens{token: "hat_test"}}
	mux := http.NewServeMux()
	proxy.register(mux)
	local := httptest.NewServer(mux)
	defer local.Close()
	api := syncclient.NewClient(local.URL, local.Client(), nil)
	ctx := t.Context()
	zero := int64(0)
	for _, scope := range []commonv1.Scope{commonv1.Scope_SCOPE_USER, commonv1.Scope_SCOPE_ORG} {
		kind := syncv1.DocumentKind_DOCUMENT_KIND_OUTPUT_STYLE
		req := &syncv1.PutDocumentRequest{Ref: &syncv1.DocumentRef{Scope: scope, Kind: kind, Key: "Review"}, BaseVersion: &zero, Content: "Explain tradeoffs."}
		saved, err := api.PutDocument(ctx, req)
		if err != nil || saved.GetDocument().GetVersion() == 0 {
			t.Fatalf("create: %v %v", saved, err)
		}
		duplicate, err := api.PutDocument(ctx, req)
		if err != nil || duplicate.GetConflict() == nil {
			t.Fatalf("duplicate: %v %v", duplicate, err)
		}
		page, err := api.ListChanges(ctx, &syncv1.ListChangesRequest{Kinds: []syncv1.DocumentKind{kind}})
		if err != nil {
			t.Fatal(err)
		}
		doc := saved.GetDocument()
		found := false
		for _, entry := range page.GetChanges() {
			if entry.GetDocument().GetId() == doc.Id {
				found = true
			}
		}
		if !found {
			t.Fatalf("missing %v in %v", doc, page)
		}
		deleted, err := api.DeleteDocument(ctx, &syncv1.DeleteDocumentRequest{Id: doc.Id, BaseVersion: &doc.Version})
		if err != nil || deleted.GetTombstone().GetId() != doc.Id {
			t.Fatalf("delete: %v %v", deleted, err)
		}
	}
}

func TestCoreProxyCloudWatches(t *testing.T) {
	for _, method := range []string{"WatchInstances", "WatchHosts", "WatchOperation", "WatchInstanceMetrics"} {
		t.Run(method, func(t *testing.T) {
			path := "/harness.cloud.v1.CloudService/" + method
			ct := "application/connect+proto"
			if method == "WatchHosts" {
				ct = "application/connect+json"
			}
			canceled := make(chan struct{})
			core := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != path || r.Header.Get("Content-Type") != ct || r.Header.Get("Authorization") != "Bearer hat_x" || r.Header.Get("Cookie") != "" {
					t.Errorf("incorrect watch request: %s %v", r.URL.Path, r.Header)
					http.Error(w, "request", 400)
					return
				}
				_, _ = io.Copy(io.Discard, r.Body)
				w.Header().Set("Content-Type", ct)
				_, _ = w.Write([]byte("snapshot"))
				w.(http.Flusher).Flush()
				select {
				case <-r.Context().Done():
					close(canceled)
				case <-time.After(5 * time.Second):
					t.Error("upstream context did not cancel")
				}
			}))
			defer core.Close()
			mux := http.NewServeMux()
			p := &CoreProxy{URL: core.URL, HTTP: core.Client(), Tokens: &proxyTokens{token: "hat_x"}}
			p.register(mux)
			proxy := httptest.NewServer(mux)
			defer proxy.Close()
			ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
			defer cancel()
			req, err := http.NewRequestWithContext(ctx, http.MethodPost, proxy.URL+path, strings.NewReader("request"))
			if err != nil {
				t.Fatal(err)
			}
			req.Header.Set("Content-Type", ct)
			req.Header.Set("Authorization", "Bearer local")
			req.Header.Set("Cookie", "session=test")
			res, err := proxy.Client().Do(req)
			if err != nil {
				t.Fatal(err)
			}
			defer res.Body.Close()
			b := make([]byte, len("snapshot"))
			if _, err = io.ReadFull(res.Body, b); err != nil || string(b) != "snapshot" || res.Header.Get("Content-Type") != ct {
				t.Fatalf("watch: %s %v", b, err)
			}
			cancel()
			select {
			case <-canceled:
			case <-time.After(2 * time.Second):
				t.Error("closing watch did not cancel upstream")
			}
		})
	}
}

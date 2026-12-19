package server

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"

	"connectrpc.com/connect"
	"github.com/xlsft/harness/packages/client/bootstrap"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/agent/v1/agentv1connect"
	authv1 "github.com/xlsft/harness/packages/client/gen/harness/auth/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/auth/v1/authv1connect"
	"github.com/xlsft/harness/packages/client/localmodels"
)

func TestSubscriptionRPC(t *testing.T) {
	t.Setenv("HARNESS_HOME", t.TempDir())
	t.Setenv("HARNESS_NO_LOCAL_MODELS", "")
	t.Setenv("HARNESS_KEYRING", "0")
	gw := localmodels.WrapPersonal(coreOnly{}, "https://server", "owner")
	srv := New(bootstrap.Options{Gateway: gw})
	defer srv.Close()
	if srv.localSubscription(t.Context(), "192.0.2.1:2222") != nil || srv.localSubscription(context.WithValue(t.Context(), remoteOriginKey{}, true), "") != nil {
		t.Fatal("remote management allowed")
	}
	_, h := srv.Handler()
	ts := httptest.NewServer(h)
	defer ts.Close()
	client := agentv1connect.NewAgentServiceClient(ts.Client(), ts.URL)
	status, err := client.GetChatGptSubscription(t.Context(), connect.NewRequest(&agentv1.GetChatGptSubscriptionRequest{}))
	if err != nil || status.Msg.Connected || status.Msg.Disabled {
		t.Fatalf("initial status %v %v", status, err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	stream, err := client.ConnectChatGpt(ctx, connect.NewRequest(&agentv1.ConnectChatGptRequest{}))
	if err != nil {
		t.Fatal(err)
	}
	if !stream.Receive() || !strings.HasPrefix(stream.Msg().AuthorizationUrl, "https://auth.openai.com/api/accounts/authorize?") {
		t.Fatalf("missing consent URL: %v", stream.Err())
	}
	cancel()
	stream.Close()
	if ok, err := srv.subscription().Connected(); ok || err != nil {
		t.Fatalf("cancelled authorization %v", err)
	}
}

func TestSubscriptionBranding(t *testing.T) {
	srv := &Server{}
	if srv.subscriptionBranding(t.Context()) != nil {
		t.Fatal("expected product defaults without a server")
	}
	handler := connect.NewUnaryHandler(authv1connect.DirectoryServiceGetServerBrandingProcedure, func(_ context.Context, req *connect.Request[authv1.GetServerBrandingRequest]) (*connect.Response[authv1.GetServerBrandingResponse], error) {
		if req.Header().Get("Authorization") != "Bearer session" {
			t.Error("missing session credentials")
		}
		return connect.NewResponse(&authv1.GetServerBrandingResponse{Branding: &authv1.ServerBranding{Name: "Studio"}}), nil
	})
	core := httptest.NewServer(handler)
	defer core.Close()
	srv.Core = &CoreProxy{HTTP: core.Client(), URL: core.URL, Tokens: &proxyTokens{token: "session"}}
	if srv.subscriptionBranding(t.Context()).GetName() != "Studio" {
		t.Fatal("expected active server identity")
	}
}

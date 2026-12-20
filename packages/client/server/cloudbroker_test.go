package server

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"connectrpc.com/connect"
	"github.com/xlsft/harness/packages/client/auth"
	"github.com/xlsft/harness/packages/client/bootstrap"
	"github.com/xlsft/harness/packages/client/gateway"
	authv1 "github.com/xlsft/harness/packages/client/gen/harness/auth/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/auth/v1/authv1connect"
	cloudv1 "github.com/xlsft/harness/packages/client/gen/harness/cloud/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/cloud/v1/cloudv1connect"
	llmv1 "github.com/xlsft/harness/packages/client/gen/harness/llm/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/llm/v1/llmv1connect"
	syncv1 "github.com/xlsft/harness/packages/client/gen/harness/sync/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/sync/v1/syncv1connect"
	fg "github.com/xlsft/harness/packages/client/internal/fakegateway"
	"github.com/xlsft/harness/packages/client/llm"
	"github.com/xlsft/harness/packages/client/pbconv"
)

type brokerGateway struct{ local atomic.Int32 }
type brokerEvents []*llmv1.StreamMessageResponse

func (s *brokerEvents) Next() (llm.StreamEvent, error) {
	if len(*s) == 0 {
		return llm.StreamEvent{}, io.EOF
	}
	e := (*s)[0]
	*s = (*s)[1:]
	return pbconv.StreamEvent(e), nil
}
func (s *brokerEvents) Close() error { return nil }
func (g *brokerGateway) Models(context.Context) (*llm.Catalog, error) {
	return &llm.Catalog{Models: []llm.Model{{ID: "server"}, {ID: "local:private/text"}}, Slots: map[string]string{"main": "server"}}, nil
}
func (g *brokerGateway) Stream(_ context.Context, r *llm.Request) (gateway.EventStream, error) {
	g.local.Add(1)
	if r.Model != "local:private/text" || r.Metadata.SessionID != "own" {
		return nil, errors.New("credential-not-for-guest")
	}
	events := brokerEvents(fg.Message("msg", fg.Thinking("reason", "sig"), fg.Text("local"), fg.ToolUse("test", "read", map[string]any{"key": 1})))
	return &events, nil
}
func (g *brokerGateway) CountTokens(context.Context, *llm.Request) (*llm.TokenCount, error) {
	return &llm.TokenCount{InputTokens: 12}, nil
}

func TestCloudBroker(t *testing.T) {
	upstream := http.NewServeMux()
	var switched atomic.Bool
	upstream.Handle(authv1connect.DeviceAuthServiceGetMeProcedure, connect.NewUnaryHandler(authv1connect.DeviceAuthServiceGetMeProcedure, func(ctx context.Context, r *connect.Request[authv1.GetMeRequest]) (*connect.Response[authv1.GetMeResponse], error) {
		id := "user"
		if switched.Load() {
			id = "other"
		}
		return connect.NewResponse(&authv1.GetMeResponse{User: &authv1.User{Id: id, Name: "Guest", Email: "private@example.org"}}), nil
	}))
	upstream.Handle(cloudv1connect.CloudServiceGetSessionBindingProcedure, connect.NewUnaryHandler(cloudv1connect.CloudServiceGetSessionBindingProcedure, func(ctx context.Context, r *connect.Request[cloudv1.GetSessionBindingRequest]) (*connect.Response[cloudv1.GetSessionBindingResponse], error) {
		id := "other"
		if r.Msg.SessionId == "own" {
			id = "guest"
		}
		return connect.NewResponse(&cloudv1.GetSessionBindingResponse{InstanceId: &id}), nil
	}))
	upstream.Handle(syncv1connect.SyncServiceGetSessionProcedure, connect.NewUnaryHandler(syncv1connect.SyncServiceGetSessionProcedure, func(ctx context.Context, r *connect.Request[syncv1.GetSessionRequest]) (*connect.Response[syncv1.GetSessionResponse], error) {
		if r.Msg.SessionId != "own" {
			t.Error("leaked session")
		}
		res := connect.NewResponse(&syncv1.GetSessionResponse{})
		res.Header().Set("Set-Cookie", "private")
		return res, nil
	}))
	upstream.Handle(syncv1connect.SyncServiceListChangesProcedure, connect.NewUnaryHandler(syncv1connect.SyncServiceListChangesProcedure, func(ctx context.Context, r *connect.Request[syncv1.ListChangesRequest]) (*connect.Response[syncv1.ListChangesResponse], error) {
		if len(r.Msg.Kinds) != 1 || r.Msg.Kinds[0] != syncv1.DocumentKind_DOCUMENT_KIND_POLICY {
			t.Error("unscoped feed")
		}
		return connect.NewResponse(&syncv1.ListChangesResponse{}), nil
	}))
	upstream.Handle(llmv1connect.GatewayServiceStreamMessageProcedure, connect.NewServerStreamHandler(llmv1connect.GatewayServiceStreamMessageProcedure, func(ctx context.Context, r *connect.Request[llmv1.StreamMessageRequest], out *connect.ServerStream[llmv1.StreamMessageResponse]) error {
		if r.Msg.Model != "server" || r.Msg.Metadata.SessionId != "own" || r.Msg.Metadata.SessionBudgetUsd != 12 {
			t.Error("unexpected forwarded model request")
		}
		return out.Send(&llmv1.StreamMessageResponse{Event: &llmv1.StreamMessageResponse_MessageStart{MessageStart: &llmv1.MessageStart{Id: "upstream"}}})
	}))
	core := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer client-secret" || r.Header.Get("Cookie") != "" || r.Header.Get("X-Test") != "" {
			t.Error("unexpected forwarded headers")
		}
		upstream.ServeHTTP(w, r)
	}))
	defer core.Close()
	g := &brokerGateway{}
	s := &Server{Core: &CoreProxy{URL: core.URL, HTTP: core.Client(), Tokens: auth.StaticToken("client-secret")}, Base: bootstrap.Options{Gateway: g, User: &auth.User{ID: "user"}}}
	broker := s.cloudBroker("guest")
	for _, path := range []string{"/harness.agent.v1.AgentService/Initialize", authv1connect.DeviceAuthServiceRefreshAccessTokenProcedure, llmv1connect.ProviderServiceListProvidersProcedure, syncv1connect.SyncServiceGetDocumentProcedure, syncv1connect.SyncServiceDeleteSessionProcedure, cloudv1connect.CloudServiceBindSessionProcedure} {
		rec := httptest.NewRecorder()
		broker.ServeHTTP(rec, httptest.NewRequest("POST", path, nil))
		if rec.Code != 404 {
			t.Fatal(path, rec.Code)
		}
	}
	guest := httptest.NewServer(broker)
	defer guest.Close()
	ctx := t.Context()
	identity, err := authv1connect.NewDeviceAuthServiceClient(guest.Client(), guest.URL).GetMe(ctx, connect.NewRequest(&authv1.GetMeRequest{}))
	if err != nil || identity.Msg.User.Email != "" || identity.Msg.User.Id != "user" {
		t.Fatal(err)
	}
	syncer := syncv1connect.NewSyncServiceClient(guest.Client(), guest.URL)
	for _, id := range []string{"", "other", "own"} {
		req := connect.NewRequest(&syncv1.GetSessionRequest{SessionId: id})
		req.Header().Set("Authorization", "Bearer guest")
		req.Header().Set("Cookie", "x=1")
		req.Header().Set("X-Test", "x")
		res, err := syncer.GetSession(ctx, req)
		if id != "own" {
			if connect.CodeOf(err) != connect.CodePermissionDenied {
				t.Fatal(id, err)
			}
		} else if err != nil || res.Header().Get("Set-Cookie") != "" {
			t.Fatal(err)
		}
	}
	if _, err = syncer.ListChanges(ctx, connect.NewRequest(&syncv1.ListChangesRequest{})); err != nil {
		t.Fatal(err)
	}
	gw := llmv1connect.NewGatewayServiceClient(guest.Client(), guest.URL)
	catalog, err := gw.ListModels(ctx, connect.NewRequest(&llmv1.ListModelsRequest{}))
	if err != nil || len(catalog.Msg.Models) != 2 {
		t.Fatal(err)
	}
	for _, m := range []string{"local:private/text", "server", "local:private/invalid"} {
		for _, id := range []string{"other", "own"} {
			stream, err := gw.StreamMessage(ctx, connect.NewRequest(&llmv1.StreamMessageRequest{Model: m, Metadata: &llmv1.RequestMetadata{SessionId: id, SessionBudgetUsd: 12}}))
			if err != nil {
				t.Fatal(err)
			}
			var body strings.Builder
			for stream.Receive() {
				body.WriteString(stream.Msg().String())
			}
			err = stream.Err()
			stream.Close()
			switch {
			case id != "own":
				if connect.CodeOf(err) != connect.CodePermissionDenied {
					t.Fatal(m, id, err)
				}
			case m == "server":
				if err != nil || !strings.Contains(body.String(), "upstream") {
					t.Fatal(body.String(), err)
				}
			case m == "local:private/invalid":
				if err == nil || strings.Contains(err.Error(), "credential-not-for-guest") {
					t.Fatal(err)
				}
			default:
				if err != nil || !strings.Contains(body.String(), "local") || !strings.Contains(body.String(), "input_json") {
					t.Fatal(body.String(), err)
				}
			}
		}
	}
	if g.local.Load() != 2 {
		t.Fatal(g.local.Load())
	}
	switched.Store(true)
	if _, err = syncer.GetSession(ctx, connect.NewRequest(&syncv1.GetSessionRequest{SessionId: "own"})); connect.CodeOf(err) != connect.CodePermissionDenied {
		t.Fatal(err)
	}
}

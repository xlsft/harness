package server

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"connectrpc.com/connect"
	authv1 "github.com/xlsft/harness/packages/client/gen/harness/auth/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/auth/v1/authv1connect"
	cloudv1 "github.com/xlsft/harness/packages/client/gen/harness/cloud/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/cloud/v1/cloudv1connect"
	decisionv1 "github.com/xlsft/harness/packages/client/gen/harness/decision/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/decision/v1/decisionv1connect"
	llmv1 "github.com/xlsft/harness/packages/client/gen/harness/llm/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/llm/v1/llmv1connect"
	"github.com/xlsft/harness/packages/client/gen/harness/prompts/v1/promptsv1connect"
	syncv1 "github.com/xlsft/harness/packages/client/gen/harness/sync/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/sync/v1/syncv1connect"
	"github.com/xlsft/harness/packages/client/rpc"
)

// The SSH tunnel authenticates its peer. This separate allowlist is deliberately
// independent of the much broader local frontend and CoreProxy routes.
type guestBroker struct {
	instance string
	server   *Server
	auth     authv1connect.DeviceAuthServiceClient
	cloud    cloudv1connect.CloudServiceClient
	mu       sync.Mutex
	owner    string
}

const brokerMaxBytes = 64 << 20

func (s *Server) cloudBroker(instanceID string) http.Handler {
	p := s.Core
	if p == nil || p.HTTP == nil || p.Tokens == nil || p.URL == "" || instanceID == "" {
		return http.NotFoundHandler()
	}
	client := *p.HTTP
	client.Jar = nil
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	opts := rpc.ClientOptions()
	b := &guestBroker{server: s, instance: instanceID, auth: authv1connect.NewDeviceAuthServiceClient(&client, p.URL, opts...), cloud: cloudv1connect.NewCloudServiceClient(&client, p.URL, opts...)}
	if s.Base.User != nil {
		b.owner = s.Base.User.ID
	}
	prompts := promptsv1connect.NewPromptServiceClient(&client, p.URL, opts...)
	syncer := syncv1connect.NewSyncServiceClient(&client, p.URL, opts...)
	decisions := decisionv1connect.NewDecisionServiceClient(&client, p.URL, opts...)
	gw := llmv1connect.NewGatewayServiceClient(&client, p.URL, opts...)
	mux := http.NewServeMux()
	mux.Handle(authv1connect.DeviceAuthServiceGetMeProcedure, connect.NewUnaryHandler(authv1connect.DeviceAuthServiceGetMeProcedure, b.getMe, connect.WithReadMaxBytes(1024)))
	brokerUnary(mux, b, promptsv1connect.PromptServiceGetBundleProcedure, prompts.GetBundle)
	brokerUnary(mux, b, decisionv1connect.DecisionServiceGetRulesOptionsProcedure, decisions.GetRulesOptions)
	brokerUnary(mux, b, decisionv1connect.DecisionServiceDecideProcedure, decisions.Decide)
	brokerUnary(mux, b, syncv1connect.SyncServiceUpsertSessionProcedure, syncer.UpsertSession)
	brokerUnary(mux, b, syncv1connect.SyncServiceAppendSessionEventsProcedure, syncer.AppendSessionEvents)
	brokerUnary(mux, b, syncv1connect.SyncServiceGetSessionProcedure, syncer.GetSession)
	brokerUnary(mux, b, syncv1connect.SyncServiceGetSessionTranscriptProcedure, syncer.GetSessionTranscript)
	brokerUnary(mux, b, syncv1connect.SyncServiceListChangesProcedure, syncer.ListChanges)
	brokerStream(mux, b, syncv1connect.SyncServiceWatchChangesProcedure, syncer.WatchChanges)
	b.models(mux, gw)
	return mux
}

func deniedGuest() error {
	return connect.NewError(connect.CodePermissionDenied, errors.New("cloud access denied"))
}

func guestError(err error) error {
	if err == nil {
		return nil
	}
	code := connect.CodeOf(err)
	if code == connect.CodeUnknown {
		code = connect.CodeUnavailable
	}
	return connect.NewError(code, errors.New("cloud request failed"))
}

func guestRequest[T any](msg *T, token string) *connect.Request[T] {
	r := connect.NewRequest(msg)
	rpc.SetBearer(r.Header(), token)
	return r
}

// Authenticate and check the binding with exactly the same credential as
// the subsequent request. A sign-in change cannot redirect an existing tunnel.
func (b *guestBroker) identity(ctx context.Context) (string, *authv1.User, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	type identity struct {
		token string
		user  *authv1.User
	}
	who, err := rpc.WithAuth(ctx, b.server.Core.Tokens, func(token string) (identity, error) {
		if token == "" {
			return identity{}, deniedGuest()
		}
		me, err := b.auth.GetMe(ctx, guestRequest(&authv1.GetMeRequest{}, token))
		if err != nil {
			return identity{}, err
		}
		return identity{token, me.Msg.User}, nil
	})
	if err != nil || who.user.GetId() == "" {
		return "", nil, deniedGuest()
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.owner == "" {
		b.owner = who.user.Id
	}
	if b.owner != who.user.Id {
		return "", nil, deniedGuest()
	}
	return who.token, who.user, nil
}

func (b *guestBroker) getMe(ctx context.Context, _ *connect.Request[authv1.GetMeRequest]) (*connect.Response[authv1.GetMeResponse], error) {
	_, u, err := b.identity(ctx)
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&authv1.GetMeResponse{User: &authv1.User{Id: u.Id, Name: u.Name}}), nil
}

func (b *guestBroker) authorize(ctx context.Context, msg any) (string, error) {
	var sessionID string
	scoped := true
	switch m := msg.(type) {
	case *syncv1.UpsertSessionRequest:
		sessionID = m.GetSession().GetInfo().GetId()
	case *syncv1.GetSessionRequest:
		sessionID = m.GetSessionId()
	case *syncv1.AppendSessionEventsRequest:
		sessionID = m.GetSessionId()
	case *syncv1.GetSessionTranscriptRequest:
		sessionID = m.GetSessionId()
	case *llmv1.StreamMessageRequest:
		sessionID = m.GetMetadata().GetSessionId()
	case *llmv1.GenerateImagesRequest:
		sessionID = m.GetMetadata().GetSessionId()
	case *decisionv1.DecideRequest:
		sessionID = m.GetSessionId()
		m.Provider = ""
	default:
		scoped = false
	}
	if scoped && strings.TrimSpace(sessionID) == "" {
		return "", deniedGuest()
	}
	token, _, err := b.identity(ctx)
	if err != nil || !scoped {
		return token, err
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	result, err := b.cloud.GetSessionBinding(ctx, guestRequest(&cloudv1.GetSessionBindingRequest{SessionId: sessionID}, token))
	if err != nil || result.Msg.GetInstanceId() != b.instance {
		return "", deniedGuest()
	}
	return token, nil
}

func policyChange(change *syncv1.Change) bool {
	return change.GetDocument().GetKind() == syncv1.DocumentKind_DOCUMENT_KIND_POLICY || change.GetTombstone().GetKind() == syncv1.DocumentKind_DOCUMENT_KIND_POLICY
}

func brokerUnary[Req, Res any](mux *http.ServeMux, b *guestBroker, path string, call func(context.Context, *connect.Request[Req]) (*connect.Response[Res], error)) {
	mux.Handle(path, connect.NewUnaryHandler(path, func(ctx context.Context, r *connect.Request[Req]) (*connect.Response[Res], error) {
		token, err := b.authorize(ctx, r.Msg)
		if err != nil {
			return nil, err
		}
		if feed, ok := any(r.Msg).(*syncv1.ListChangesRequest); ok {
			feed.Kinds = []syncv1.DocumentKind{syncv1.DocumentKind_DOCUMENT_KIND_POLICY}
		}
		res, err := call(ctx, guestRequest(r.Msg, token))
		if err != nil {
			return nil, guestError(err)
		}
		if feed, ok := any(res.Msg).(*syncv1.ListChangesResponse); ok {
			for _, change := range feed.Changes {
				if !policyChange(change) {
					return nil, deniedGuest()
				}
			}
		}
		return connect.NewResponse(res.Msg), nil
	}, connect.WithReadMaxBytes(brokerMaxBytes)))
}

func brokerStream[Req, Res any](mux *http.ServeMux, b *guestBroker, path string, call func(context.Context, *connect.Request[Req]) (*connect.ServerStreamForClient[Res], error)) {
	mux.Handle(path, connect.NewServerStreamHandler(path, func(ctx context.Context, r *connect.Request[Req], out *connect.ServerStream[Res]) error {
		token, err := b.authorize(ctx, r.Msg)
		if err != nil {
			return err
		}
		if feed, ok := any(r.Msg).(*syncv1.WatchChangesRequest); ok {
			feed.Kinds = []syncv1.DocumentKind{syncv1.DocumentKind_DOCUMENT_KIND_POLICY}
		}
		in, err := call(ctx, guestRequest(r.Msg, token))
		if err != nil {
			return guestError(err)
		}
		defer in.Close()
		for in.Receive() {
			if feed, ok := any(in.Msg()).(*syncv1.WatchChangesResponse); ok && feed.GetChange() != nil && !policyChange(feed.GetChange()) {
				return deniedGuest()
			}
			if err = out.Send(in.Msg()); err != nil {
				return err
			}
		}
		return guestError(in.Err())
	}, connect.WithReadMaxBytes(brokerMaxBytes)))
}

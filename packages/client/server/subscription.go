package server

import (
	"context"
	"errors"
	"strings"

	"connectrpc.com/connect"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	authv1 "github.com/xlsft/harness/packages/client/gen/harness/auth/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/auth/v1/authv1connect"
	"github.com/xlsft/harness/packages/client/localmodels"
	"github.com/xlsft/harness/packages/client/rpc"
)

func (s *Server) subscription() *localmodels.Subscription {
	if r, ok := s.Base.Gateway.(*localmodels.Router); ok {
		return r.Plan
	}
	return nil
}

// GetChatGptSubscription exposes only device connection and policy status.
func (s *Server) GetChatGptSubscription(ctx context.Context, req *connect.Request[agentv1.GetChatGptSubscriptionRequest]) (*connect.Response[agentv1.GetChatGptSubscriptionResponse], error) {
	p := s.localSubscription(ctx, req.Peer().Addr)
	connected, err := p.Connected()
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, errors.New("cannot read ChatGPT connection"))
	}
	return connect.NewResponse(&agentv1.GetChatGptSubscriptionResponse{Connected: connected, Disabled: p.Disabled()}), nil
}

// ConnectChatGpt sends the consent URL and waits for the local browser callback.
func (s *Server) ConnectChatGpt(ctx context.Context, req *connect.Request[agentv1.ConnectChatGptRequest], stream *connect.ServerStream[agentv1.ConnectChatGptResponse]) error {
	p := s.localSubscription(ctx, req.Peer().Addr)
	if p.Disabled() {
		return localErr(localmodels.ErrDisabledByPolicy)
	}
	if err := p.WithCallbackBranding(s.subscriptionBranding, req.Header().Get("X-Harness-Theme")).Connect(ctx, func(url string) error { return stream.Send(&agentv1.ConnectChatGptResponse{AuthorizationUrl: url}) }); err != nil {
		return connect.NewError(connect.CodeFailedPrecondition, errors.New("unable to connect ChatGPT"))
	}
	return stream.Send(&agentv1.ConnectChatGptResponse{Connected: true})
}

// DisconnectChatGpt remains available after a policy change.
func (s *Server) DisconnectChatGpt(ctx context.Context, req *connect.Request[agentv1.DisconnectChatGptRequest]) (*connect.Response[agentv1.DisconnectChatGptResponse], error) {
	p := s.localSubscription(ctx, req.Peer().Addr)
	if p == nil {
		return nil, localErr(localmodels.ErrDisabledByPolicy)
	}
	confirmed, err := p.Disconnect(ctx)
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, errors.New("cannot disconnect ChatGPT"))
	}
	return connect.NewResponse(&agentv1.DisconnectChatGptResponse{RevocationUnconfirmed: !confirmed}), nil
}

func (s *Server) localSubscription(ctx context.Context, addr string) *localmodels.Subscription {
	remote, _ := ctx.Value(remoteOriginKey{}).(bool)
	if remote || !localPeer(addr) {
		return nil
	}
	return s.subscription()
}

// ListSubscriptions reports available plans and local status without returning credentials.
func (s *Server) ListSubscriptions(ctx context.Context, req *connect.Request[agentv1.ListSubscriptionsRequest]) (*connect.Response[agentv1.ListSubscriptionsResponse], error) {
	plans, err := s.localSubscription(ctx, req.Peer().Addr).Plans()
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, errors.New("cannot read subscriptions"))
	}
	result := &agentv1.ListSubscriptionsResponse{}
	for _, p := range plans {
		result.Providers = append(result.Providers, &agentv1.SubscriptionProvider{Id: p.ID, Name: p.Name, KeyUrl: p.KeyURL, Oauth: p.OAuth, Connected: p.Connected, Disabled: p.Disabled, ModelCount: uint32(p.ModelCount)})
	}
	return connect.NewResponse(result), nil
}

// ConnectSubscription accepts an explicit personal key or opens a browser for OAuth.
func (s *Server) ConnectSubscription(ctx context.Context, req *connect.Request[agentv1.ConnectSubscriptionRequest], stream *connect.ServerStream[agentv1.ConnectSubscriptionResponse]) error {
	p := s.localSubscription(ctx, req.Peer().Addr)
	err := p.WithCallbackBranding(s.subscriptionBranding, req.Header().Get("X-Harness-Theme")).ConnectPlan(ctx, req.Msg.ProviderId, req.Msg.ApiKey, func(url string) error {
		return stream.Send(&agentv1.ConnectSubscriptionResponse{AuthorizationUrl: url})
	})
	if errors.Is(err, localmodels.ErrDisabledByPolicy) {
		return localErr(err)
	}
	if err != nil {
		return connect.NewError(connect.CodeFailedPrecondition, errors.New("unable to connect subscription"))
	}
	return stream.Send(&agentv1.ConnectSubscriptionResponse{Connected: true})
}

// DisconnectSubscription removes only this account's local registration.
func (s *Server) DisconnectSubscription(ctx context.Context, req *connect.Request[agentv1.DisconnectSubscriptionRequest]) (*connect.Response[agentv1.DisconnectSubscriptionResponse], error) {
	p := s.localSubscription(ctx, req.Peer().Addr)
	if p == nil {
		return nil, localErr(localmodels.ErrDisabledByPolicy)
	}
	if err := p.DisconnectPlan(ctx, req.Msg.ProviderId); err != nil {
		return nil, connect.NewError(connect.CodeFailedPrecondition, errors.New("unable to disconnect subscription"))
	}
	return connect.NewResponse(&agentv1.DisconnectSubscriptionResponse{}), nil
}

func (s *Server) subscriptionBranding(ctx context.Context) *authv1.ServerBranding {
	core := s.Core
	if core == nil || core.URL == "" || core.Tokens == nil {
		return nil
	}
	hc := core.HTTP
	if hc == nil {
		hc = rpc.HTTPClient(core.URL)
	}
	client := authv1connect.NewDirectoryServiceClient(hc, strings.TrimRight(core.URL, "/"), rpc.ClientOptions()...)
	res, err := rpc.WithAuth(ctx, core.Tokens, func(token string) (*connect.Response[authv1.GetServerBrandingResponse], error) {
		req := connect.NewRequest(&authv1.GetServerBrandingRequest{})
		rpc.SetBearer(req.Header(), token)
		return client.GetServerBranding(ctx, req)
	})
	if err != nil {
		// Branding is optional even when the directory service is unavailable.
		return nil
	}
	return res.Msg.GetBranding()
}

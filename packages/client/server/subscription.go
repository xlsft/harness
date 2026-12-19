package server

import (
	"context"
	"errors"

	"connectrpc.com/connect"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	"github.com/xlsft/harness/packages/client/localmodels"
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
	if err := p.Connect(ctx, func(url string) error { return stream.Send(&agentv1.ConnectChatGptResponse{AuthorizationUrl: url}) }); err != nil {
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

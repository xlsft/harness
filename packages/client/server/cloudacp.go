package server

import (
	"context"
	"errors"
	"strings"

	"connectrpc.com/connect"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/agent/v1/agentv1connect"
)

// The current ACP launcher starts arbitrary provider CLIs with direct access
// to their working directory, credentials and subprocesses. ACP client file
// and terminal callbacks alone cannot confine such a CLI to a guest.
// Never route these calls through the desktop's registry or session handlers.
func (s *Server) sessionRoutes() agentv1connect.AgentServiceHandler {
	if s.CloudGuest {
		return cloudRouted{routed{s}}
	}
	return acpRouted{routed{s}}
}

type cloudRouted struct{ routed }

const cloudAcpRefusal = "These ACP agents can access local files and terminals. Choose a Harness model for this cloud instance."

func unsupportedCloudAcp() error {
	return connect.NewError(connect.CodeFailedPrecondition, errors.New(cloudAcpRefusal))
}

func (r cloudRouted) CreateSession(ctx context.Context, req *connect.Request[agentv1.CreateSessionRequest]) (*connect.Response[agentv1.CreateSessionResponse], error) {
	if engine := strings.TrimSpace(req.Msg.GetEngine()); engine != "" && engine != "harness" {
		return nil, unsupportedCloudAcp()
	}
	return r.routed.CreateSession(ctx, req)
}

func (r cloudRouted) SetModel(ctx context.Context, req *connect.Request[agentv1.SetModelRequest]) (*connect.Response[agentv1.SetModelResponse], error) {
	if engine := strings.TrimSpace(req.Msg.GetEngine()); engine != "" && engine != "harness" {
		return nil, unsupportedCloudAcp()
	}
	return r.routed.SetModel(ctx, req)
}

func (cloudRouted) ListAcpAgents(context.Context, *connect.Request[agentv1.ListAcpAgentsRequest]) (*connect.Response[agentv1.ListAcpAgentsResponse], error) {
	return connect.NewResponse(&agentv1.ListAcpAgentsResponse{SessionSwitchRefusal: cloudAcpRefusal}), nil
}

func (cloudRouted) InstallAcpAgent(context.Context, *connect.Request[agentv1.InstallAcpAgentRequest], *connect.ServerStream[agentv1.InstallAcpAgentResponse]) error {
	return unsupportedCloudAcp()
}

func (cloudRouted) UpdateAcpAgent(context.Context, *connect.Request[agentv1.UpdateAcpAgentRequest], *connect.ServerStream[agentv1.UpdateAcpAgentResponse]) error {
	return unsupportedCloudAcp()
}

func (cloudRouted) UninstallAcpAgent(context.Context, *connect.Request[agentv1.UninstallAcpAgentRequest]) (*connect.Response[agentv1.UninstallAcpAgentResponse], error) {
	return nil, unsupportedCloudAcp()
}

func (cloudRouted) AuthenticateAcpAgent(context.Context, *connect.Request[agentv1.AuthenticateAcpAgentRequest]) (*connect.Response[agentv1.AuthenticateAcpAgentResponse], error) {
	return nil, unsupportedCloudAcp()
}

func (cloudRouted) SetAcpMode(context.Context, *connect.Request[agentv1.SetAcpModeRequest]) (*connect.Response[agentv1.SetAcpModeResponse], error) {
	return nil, unsupportedCloudAcp()
}

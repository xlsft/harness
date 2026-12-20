package server

import (
	"strings"
	"testing"

	"connectrpc.com/connect"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
)

func TestCloudAgentIsolation(t *testing.T) {
	s := &Server{CloudGuest: true}
	ctx := t.Context()
	r := s.sessionRoutes()
	list, err := r.ListAcpAgents(ctx, connect.NewRequest(&agentv1.ListAcpAgentsRequest{Refresh: true}))
	if err != nil || len(list.Msg.Agents) != 0 || list.Msg.SessionSwitchRefusal != cloudAcpRefusal {
		t.Fatalf("guest agent list: %v %v", list, err)
	}
	refused := func(err error) {
		t.Helper()
		if connect.CodeOf(err) != connect.CodeFailedPrecondition || !strings.Contains(err.Error(), cloudAcpRefusal) {
			t.Fatalf("missing cloud isolation refusal: %v", err)
		}
	}
	for _, engine := range []string{"acp:fake", " acp:fake ", "unknown"} {
		for _, resume := range []string{"", "other"} {
			_, err = r.CreateSession(ctx, connect.NewRequest(&agentv1.CreateSessionRequest{Engine: engine, ResumeSessionId: resume}))
			refused(err)
		}
		_, err = r.SetModel(ctx, connect.NewRequest(&agentv1.SetModelRequest{Engine: engine}))
		refused(err)
	}
	refused(r.InstallAcpAgent(ctx, nil, nil))
	refused(r.UpdateAcpAgent(ctx, nil, nil))
	_, err = r.UninstallAcpAgent(ctx, nil)
	refused(err)
	_, err = r.AuthenticateAcpAgent(ctx, nil)
	refused(err)
	_, err = r.SetAcpMode(ctx, nil)
	refused(err)
	if s.acp.reg != nil {
		t.Fatal("guest accessed ACP registry")
	}
	for _, engine := range []string{"", "harness"} {
		_, err = r.CreateSession(ctx, connect.NewRequest(&agentv1.CreateSessionRequest{Engine: engine, Fork: true}))
		if connect.CodeOf(err) != connect.CodeInvalidArgument {
			t.Fatalf("Harness request bypassed validation: %v", err)
		}
	}
	if _, ok := (&Server{}).sessionRoutes().(acpRouted); !ok {
		t.Fatal("local ACP disabled")
	}
}

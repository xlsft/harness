package server_test

import (
	"strings"
	"testing"

	"connectrpc.com/connect"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
)

func TestPreviewLinkRejectsPrivateTargets(t *testing.T) {
	h := startHarness(t, nil, nil)
	_, err := h.client.PreviewLink(h.ctx, connect.NewRequest(&agentv1.PreviewLinkRequest{Url: "http://127.0.0.1/private?token=secret"}))
	if connect.CodeOf(err) != connect.CodeUnavailable || strings.Contains(err.Error(), "secret") {
		t.Fatalf("unexpected preview error: %v", err)
	}
}

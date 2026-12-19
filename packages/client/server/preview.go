package server

import (
	"context"
	"errors"

	"connectrpc.com/connect"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	"github.com/xlsft/harness/packages/client/web"
)

// PreviewLink returns display metadata without exposing upstream errors or credentials.
func (s *Server) PreviewLink(ctx context.Context, req *connect.Request[agentv1.PreviewLinkRequest]) (*connect.Response[agentv1.PreviewLinkResponse], error) {
	preview, err := web.PreviewLink(ctx, req.Msg)
	if err != nil {
		return nil, connect.NewError(connect.CodeUnavailable, errors.New("link preview unavailable"))
	}
	return connect.NewResponse(preview), nil
}

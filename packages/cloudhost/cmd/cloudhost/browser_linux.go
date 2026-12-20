package main

import (
	"context"
	"net"
	"net/http"
	"time"

	"connectrpc.com/connect"
	"github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1/cloudhostv1connect"
	"github.com/xlsft/harness/packages/cloudhost/internal/host"
)

func rpcServer(ctx context.Context, service cloudhostv1connect.HostServiceHandler, local bool) *http.Server {
	protocols := new(http.Protocols)
	protocols.SetHTTP1(true)
	protocols.SetHTTP2(!local)
	protocols.SetUnencryptedHTTP2(local)
	path, handler := cloudhostv1connect.NewHostServiceHandler(service, connect.WithConditionalHandlerOptions(func(spec connect.Spec) []connect.HandlerOption {
		limit := 16 << 10
		if spec.Procedure == cloudhostv1connect.HostServicePreviewProcedure || spec.Procedure == cloudhostv1connect.HostServiceSSHProcedure {
			// A 64 KiB payload plus protobuf framing (or base64 in Connect JSON).
			limit = 90 << 10
		}
		return []connect.HandlerOption{connect.WithReadMaxBytes(limit)}
	}))
	mux := http.NewServeMux()
	mux.Handle(cloudhostv1connect.HostServicePreviewProcedure, host.PreviewTransport(handler))
	mux.Handle(cloudhostv1connect.HostServiceSSHProcedure, host.PreviewTransport(handler))
	mux.Handle(path, handler)
	return &http.Server{Handler: mux, Protocols: protocols, BaseContext: func(net.Listener) context.Context { return ctx }, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second}
}

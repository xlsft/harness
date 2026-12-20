package main

import (
	"bytes"
	"context"
	"net"
	"net/http"
	"path/filepath"
	"testing"
	"time"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1/cloudhostv1connect"
)

type previewEcho struct {
	cloudhostv1connect.UnimplementedHostServiceHandler
}

func (previewEcho) Preview(ctx context.Context, stream *connect.BidiStream[pb.PreviewRequest, pb.PreviewResponse]) error {
	req, err := stream.Receive()
	if err != nil {
		return err
	}
	return stream.Send(&pb.PreviewResponse{Data: req.Data})
}

func (previewEcho) Inspect(ctx context.Context, req *connect.Request[pb.InspectRequest]) (*connect.Response[pb.InspectResponse], error) {
	return connect.NewResponse(&pb.InspectResponse{EngineId: "gvisor"}), nil
}

func TestPreviewTransport(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	listener, err := net.Listen("unix", filepath.Join(t.TempDir(), "h.sock"))
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	server := rpcServer(ctx, previewEcho{}, true)
	defer server.Close()
	go server.Serve(listener)
	external := rpcServer(ctx, previewEcho{}, false)
	if external.Protocols.UnencryptedHTTP2() || !external.Protocols.HTTP2() || !external.Protocols.HTTP1() {
		t.Fatal("unexpected TLS protocols")
	}
	for _, bidi := range []bool{false, true} {
		var protocols http.Protocols
		protocols.SetHTTP1(!bidi)
		protocols.SetUnencryptedHTTP2(bidi)
		transport := &http.Transport{Protocols: &protocols, DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "unix", listener.Addr().String())
		}}
		defer transport.CloseIdleConnections()
		client := cloudhostv1connect.NewHostServiceClient(&http.Client{Transport: transport}, "http://localhost")
		if !bidi {
			r, err := client.Inspect(ctx, connect.NewRequest(&pb.InspectRequest{}))
			if err != nil || r.Msg.EngineId != "gvisor" {
				t.Fatal("HTTP/1.1 unary calls stopped working", err)
			}
			continue
		}
		stream := client.Preview(ctx)
		defer stream.CloseResponse()
		defer stream.CloseRequest()
		data := bytes.Repeat([]byte{0xff}, 64<<10)
		if err := stream.Send(&pb.PreviewRequest{Data: data}); err != nil {
			t.Fatal(err)
		}
		r, err := stream.Receive()
		if err != nil || !bytes.Equal(r.Data, data) {
			t.Fatal("HTTP/2 data truncated", err)
		}
	}
}

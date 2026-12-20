package host

import (
	"context"
	"net/http/httptest"
	"testing"
	"time"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1/cloudhostv1connect"
)

func TestPreviewRejectsInvalidDestinationWithoutWaitingForLifecycle(t *testing.T) {
	s := New(t.TempDir())
	s.gate <- struct{}{}
	defer func() { <-s.gate }()
	_, handler := cloudhostv1connect.NewHostServiceHandler(s)
	server := httptest.NewUnstartedServer(PreviewTransport(handler))
	server.EnableHTTP2 = true
	server.StartTLS()
	defer server.Close()
	client := cloudhostv1connect.NewHostServiceClient(server.Client(), server.URL)
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	for _, req := range []*pb.PreviewRequest{
		{InstanceId: "../guest", UserId: "u", Port: 80},
		{InstanceId: "guest", Port: 80},
		{InstanceId: "guest", UserId: "u", Port: 0},
		{InstanceId: "guest", UserId: "u", Port: 65536},
		{InstanceId: "guest", UserId: "u", Port: 8080, Data: []byte("GET /")},
	} {
		stream := client.Preview(ctx)
		if err := stream.Send(req); err != nil {
			t.Fatal(err)
		}
		_, err := stream.Receive()
		stream.CloseRequest()
		stream.CloseResponse()
		if connect.CodeOf(err) != connect.CodeInvalidArgument {
			t.Fatalf("unexpected result for %v: %v", req, err)
		}
	}
}

package server

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/coder/websocket"
	cloudv1 "github.com/xlsft/harness/packages/client/gen/harness/cloud/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/cloud/v1/cloudv1connect"
	"github.com/xlsft/harness/packages/client/rpc"
)

func (p *CoreProxy) previewClient() *http.Client {
	client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	if p.HTTP != nil {
		client.Transport = p.HTTP.Transport
	}
	return client
}

// PreviewName returns the server's DNS label only for a bound session.
func (p *CoreProxy) PreviewName(ctx context.Context, sessionID string) (string, error) {
	binding, err := p.previewBinding(ctx, sessionID)
	if err != nil || binding.GetInstanceId() == "" {
		return "", err
	}
	return binding.GetName(), nil
}

func (p *CoreProxy) previewBinding(ctx context.Context, sessionID string) (*cloudv1.GetSessionBindingResponse, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	client := cloudv1connect.NewCloudServiceClient(p.previewClient(), p.URL, rpc.ClientOptions()...)
	return rpc.WithAuth(ctx, p.Tokens, func(token string) (*cloudv1.GetSessionBindingResponse, error) {
		req := connect.NewRequest(&cloudv1.GetSessionBindingRequest{SessionId: sessionID})
		rpc.SetBearer(req.Header(), token)
		res, err := client.GetSessionBinding(ctx, req)
		if err != nil {
			return nil, err
		}
		return res.Msg, nil
	})
}

// DialPreview opens one TCP stream. Harness rechecks the binding and access on every upgrade.
func (p *CoreProxy) DialPreview(ctx context.Context, sessionID, name string, port int) (net.Conn, error) {
	query := url.Values{"sessionId": {sessionID}, "name": {name}, "port": {strconv.Itoa(port)}}
	endpoint := strings.TrimRight(p.URL, "/") + "/api/cloud/preview?" + query.Encode()
	handshake, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	return rpc.WithAuth(handshake, p.Tokens, func(token string) (net.Conn, error) {
		headers := make(http.Header)
		rpc.SetBearer(headers, token)
		ws, res, err := websocket.Dial(handshake, endpoint, &websocket.DialOptions{HTTPClient: p.previewClient(), HTTPHeader: headers})
		if err != nil {
			if res != nil && res.StatusCode == http.StatusUnauthorized {
				return nil, connect.NewError(connect.CodeUnauthenticated, errors.New("preview authentication required"))
			}
			return nil, err
		}
		conn := websocket.NetConn(ctx, ws, websocket.MessageBinary)
		ws.SetReadLimit(64 << 10)
		return conn, nil
	})
}

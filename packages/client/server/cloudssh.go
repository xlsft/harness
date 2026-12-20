package server

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/coder/websocket"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	"github.com/xlsft/harness/packages/client/rpc"
	"github.com/xlsft/harness/packages/client/sshhost/cloud"
)

type cloudConnection struct {
	cancel context.CancelFunc
	ready  *agentv1.SshConnection
}

type cloudSocket struct {
	net.Conn
	key string
}

func (p *CoreProxy) dialCloudSSH(start, lifetime context.Context, instance string) (*cloudSocket, error) {
	target := strings.TrimRight(p.URL, "/") + "/api/cloud/ssh?" + url.Values{"instanceId": {instance}}.Encode()
	var status int
	socket, err := rpc.WithAuth(start, p.Tokens, func(token string) (*cloudSocket, error) {
		status = 0
		if token == "" {
			return nil, connect.NewError(connect.CodeUnauthenticated, errors.New("sign in required"))
		}
		h := make(http.Header)
		rpc.SetBearer(h, token)
		ws, res, err := websocket.Dial(start, target, &websocket.DialOptions{HTTPClient: p.previewClient(), HTTPHeader: h})
		if err != nil {
			if res != nil {
				status = res.StatusCode
				if status == http.StatusUnauthorized {
					return nil, connect.NewError(connect.CodeUnauthenticated, errors.New("instance authentication required"))
				}
			}
			return nil, err
		}
		if res.Header.Get("X-Harness-SSH-User") != "harness" || res.Header.Get("X-Harness-SSH-Host-Key") == "" {
			ws.CloseNow()
			return nil, errors.New("missing instance SSH identity")
		}
		c := websocket.NetConn(lifetime, ws, websocket.MessageBinary)
		ws.SetReadLimit(64 << 10)
		return &cloudSocket{Conn: c, key: res.Header.Get("X-Harness-SSH-Host-Key")}, nil
	})
	// WithAuth refreshes on 401 and translates Connect errors into model API
	// errors. Map the final upgrade status here to retain session RPC codes.
	switch status {
	case http.StatusForbidden:
		return nil, connect.NewError(connect.CodePermissionDenied, errors.New("instance access denied"))
	case http.StatusPreconditionFailed:
		return nil, connect.NewError(connect.CodeFailedPrecondition, errors.New("instance is not ready for cloud sessions"))
	case http.StatusGatewayTimeout:
		return nil, connect.NewError(connect.CodeDeadlineExceeded, errors.New("cloud host did not respond in time"))
	}
	return socket, err
}

func (r *sshHostService) ConnectCloudInstance(ctx context.Context, req *connect.Request[agentv1.ConnectCloudInstanceRequest], stream *connect.ServerStream[agentv1.ConnectCloudInstanceResponse]) error {
	id := req.Msg.GetInstanceId()
	if strings.TrimSpace(id) == "" {
		return connect.NewError(connect.CodeInvalidArgument, errors.New("instance ID is required"))
	}
	if r.s.Core == nil {
		return connect.NewError(connect.CodeUnauthenticated, errors.New("sign in required"))
	}
	r.init()
	host := "cloud:" + id
	lifetime, cancel := context.WithCancel(r.s.ctx)
	entry := &cloudConnection{cancel: cancel}
	r.cloudMu.Lock()
	if previous := r.cloud[host]; previous != nil {
		previous.cancel()
	}
	r.cloud[host] = entry
	r.cloudMu.Unlock()
	context.AfterFunc(lifetime, func() {
		r.cloudMu.Lock()
		defer r.cloudMu.Unlock()
		if r.cloud[host] == entry {
			delete(r.cloud, host)
		}
	})
	success := false
	defer func() {
		if !success {
			cancel()
		}
	}()
	start, finish := context.WithTimeout(ctx, 60*time.Second)
	defer finish()
	stop := context.AfterFunc(start, cancel)
	defer stop()
	halt := context.AfterFunc(lifetime, finish)
	defer halt()
	if err := stream.Send(&agentv1.ConnectCloudInstanceResponse{Stage: "connect", Message: "Connecting to the instance"}); err != nil {
		return err
	}
	socket, err := r.s.Core.dialCloudSSH(start, lifetime, id)
	if err != nil {
		return err
	}
	ep, err := cloud.Start(lifetime, cancel, socket, socket.key, req.Msg.GetOrigin(), r.s.cloudBroker(id), r.s.cloudBrowser(id))
	if err != nil {
		return connect.NewError(connect.CodeUnavailable, err)
	}
	if !stop() || lifetime.Err() != nil {
		return connect.NewError(connect.CodeCanceled, errors.New("instance connection canceled"))
	}
	c := &agentv1.SshConnection{HostId: host, Url: ep.URL, Token: ep.Token, Platform: "linux-amd64"}
	r.cloudMu.Lock()
	entry.ready = c
	r.cloudMu.Unlock()
	if err := stream.Send(&agentv1.ConnectCloudInstanceResponse{Stage: "ready", Message: "Connected", Connection: c}); err != nil {
		return err
	}
	success = true
	return nil
}

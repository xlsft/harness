package server

import (
	"connectrpc.com/connect"
	"context"
	"github.com/coder/websocket"
	cloudv1 "github.com/xlsft/harness/packages/client/gen/harness/cloud/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/cloud/v1/cloudv1connect"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

type bindingServer struct {
	cloudv1connect.UnimplementedCloudServiceHandler
}

func (bindingServer) GetSessionBinding(_ context.Context, req *connect.Request[cloudv1.GetSessionBindingRequest]) (*connect.Response[cloudv1.GetSessionBindingResponse], error) {
	if req.Header().Get("Authorization") != "Bearer hat_fresh" {
		return nil, connect.NewError(connect.CodeUnauthenticated, nil)
	}
	id := "instance"
	res := &cloudv1.GetSessionBindingResponse{Name: "dev"}
	if req.Msg.SessionId == "cloud" {
		res.InstanceId = &id
	}
	return connect.NewResponse(res), nil
}
func TestCloudPreview(t *testing.T) {
	mux := http.NewServeMux()
	mux.Handle(cloudv1connect.NewCloudServiceHandler(bindingServer{}))
	mux.HandleFunc("/api/cloud/preview", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer hat_fresh" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		q := r.URL.Query()
		if q.Get("sessionId") != "session+1" || q.Get("name") != "dev" || q.Get("port") != "5173" || r.Header.Get("Origin") != "" {
			t.Error("invalid upgrade")
		}
		ws, err := websocket.Accept(w, r, nil)
		if err != nil {
			t.Error(err)
			return
		}
		defer ws.CloseNow()
		typ, msg, err := ws.Read(r.Context())
		if err != nil || typ != websocket.MessageBinary {
			t.Errorf("read %v %v", typ, err)
			return
		}
		if err := ws.Write(r.Context(), typ, msg); err != nil {
			t.Error(err)
		}
	})
	srv := httptest.NewTLSServer(mux)
	defer srv.Close()
	p := &CoreProxy{URL: srv.URL + "/", Tokens: &proxyTokens{token: "hat_old"}, HTTP: srv.Client()}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c, err := p.DialPreview(ctx, "session+1", "dev", 5173)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if _, err := io.WriteString(c, "hello"); err != nil {
		t.Fatal(err)
	}
	buf := make([]byte, 5)
	if _, err := io.ReadFull(c, buf); err != nil || string(buf) != "hello" {
		t.Fatalf("echo %q %v", buf, err)
	}
	for id, want := range map[string]string{"cloud": "dev", "local": ""} {
		if name, err := p.PreviewName(ctx, id); err != nil || name != want {
			t.Fatalf("binding %s %q %v", id, name, err)
		}
	}
}
func TestCloudPreviewDeniesRedirect(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/cloud/preview" {
			t.Error("followed redirect")
			return
		}
		http.Redirect(w, r, "/other", http.StatusFound)
	}))
	defer srv.Close()
	p := &CoreProxy{URL: srv.URL, Tokens: &proxyTokens{token: "hat_fresh"}}
	if c, err := p.DialPreview(t.Context(), "session", "dev", 5173); err == nil {
		c.Close()
		t.Error("redirect accepted")
	}
}

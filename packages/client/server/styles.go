package server

import (
	"context"
	"errors"
	"net/http"

	"connectrpc.com/connect"
	syncv1 "github.com/xlsft/harness/packages/client/gen/harness/sync/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/sync/v1/syncv1connect"
	"github.com/xlsft/harness/packages/client/syncclient"
)

// Expose only the document operations needed by the preset editor. The core
// checks ownership, organization permissions and optimistic versions.
func (p *CoreProxy) registerStyles(mux *http.ServeMux) {
	docs := syncclient.NewClient(p.URL, p.HTTP, p.Tokens)
	allowed := func(kind syncv1.DocumentKind) bool {
		return kind == syncv1.DocumentKind_DOCUMENT_KIND_OUTPUT_STYLE || kind == syncv1.DocumentKind_DOCUMENT_KIND_SETTINGS
	}
	denied := connect.NewError(connect.CodePermissionDenied, errors.New("unsupported style operation"))
	registerStyleOperation(mux, syncv1connect.SyncServiceListChangesProcedure, func(ctx context.Context, req *syncv1.ListChangesRequest) (*syncv1.ListChangesResponse, error) {
		if len(req.Kinds) == 0 {
			return nil, denied
		}
		for _, kind := range req.Kinds {
			if !allowed(kind) {
				return nil, denied
			}
		}
		return docs.ListChanges(ctx, req)
	})
	registerStyleOperation(mux, syncv1connect.SyncServicePutDocumentProcedure, func(ctx context.Context, req *syncv1.PutDocumentRequest) (*syncv1.PutDocumentResponse, error) {
		if !allowed(req.GetRef().GetKind()) || req.BaseVersion == nil {
			return nil, denied
		}
		return docs.PutDocument(ctx, req)
	})
	registerStyleOperation(mux, syncv1connect.SyncServiceDeleteDocumentProcedure, func(ctx context.Context, req *syncv1.DeleteDocumentRequest) (*syncv1.DeleteDocumentResponse, error) {
		if req.GetBaseVersion() <= 0 {
			return nil, denied
		}
		current, err := docs.GetDocument(ctx, &syncv1.GetDocumentRequest{Selector: &syncv1.GetDocumentRequest_Id{Id: req.Id}})
		if err != nil {
			return nil, err
		}
		if current.GetDocument().GetKind() != syncv1.DocumentKind_DOCUMENT_KIND_OUTPUT_STYLE {
			return nil, denied
		}
		return docs.DeleteDocument(ctx, req)
	})
}

func registerStyleOperation[Req, Res any](mux *http.ServeMux, path string, run func(context.Context, *Req) (*Res, error)) {
	mux.Handle(path, connect.NewUnaryHandler(path, func(ctx context.Context, r *connect.Request[Req]) (*connect.Response[Res], error) {
		ctx, cancel := context.WithTimeout(ctx, sessionSyncTimeout)
		defer cancel()
		result, err := run(ctx, r.Msg)
		if err != nil {
			if connect.CodeOf(err) == connect.CodePermissionDenied {
				return nil, err
			}
			return nil, syncError(err)
		}
		return connect.NewResponse(result), nil
	}, connect.WithReadMaxBytes(coreProxyMaxBody)))
}

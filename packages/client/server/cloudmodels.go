package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"connectrpc.com/connect"
	llmv1 "github.com/xlsft/harness/packages/client/gen/harness/llm/v1"
	"github.com/xlsft/harness/packages/client/gen/harness/llm/v1/llmv1connect"
	"github.com/xlsft/harness/packages/client/images"
	"github.com/xlsft/harness/packages/client/llm"
	"github.com/xlsft/harness/packages/client/localmodels"
	"github.com/xlsft/harness/packages/client/pbconv"
)

// The guest sees the merged catalog, but a local: request is opened by the
// originating device. Server requests keep their original budget and metadata.
func (b *guestBroker) models(mux *http.ServeMux, gw llmv1connect.GatewayServiceClient) {
	mux.Handle(llmv1connect.GatewayServiceListModelsProcedure, connect.NewUnaryHandler(llmv1connect.GatewayServiceListModelsProcedure, b.listModels, connect.WithReadMaxBytes(1024)))
	brokerUnary(mux, b, llmv1connect.GatewayServiceCountTokensProcedure, func(ctx context.Context, r *connect.Request[llmv1.CountTokensRequest]) (*connect.Response[llmv1.CountTokensResponse], error) {
		m := r.Msg
		if !localmodels.IsLocal(m.Model) {
			return gw.CountTokens(ctx, r)
		}
		if b.server.Base.Gateway == nil {
			return nil, deniedGuest()
		}
		req := pbconv.FromStreamRequest(&llmv1.StreamMessageRequest{Model: m.Model, System: m.System, Messages: m.Messages, Tools: m.Tools})
		count, err := b.server.Base.Gateway.CountTokens(ctx, req)
		if err != nil {
			return nil, err
		}
		return connect.NewResponse(&llmv1.CountTokensResponse{InputTokens: int64(count.InputTokens), Estimated: count.Estimated}), nil
	})
	brokerUnary(mux, b, llmv1connect.GatewayServiceGenerateImagesProcedure, func(ctx context.Context, r *connect.Request[llmv1.GenerateImagesRequest]) (*connect.Response[llmv1.GenerateImagesResponse], error) {
		m := r.Msg
		if !localmodels.IsLocal(m.Model) {
			return gw.GenerateImages(ctx, r)
		}
		generator, ok := b.server.Base.Gateway.(images.Generator)
		if !ok || m.Count < 0 || m.Count > 4 || len(m.InputImages) > 8 {
			return nil, deniedGuest()
		}
		req := images.Request{Model: m.Model, Prompt: m.Prompt, Count: int(m.Count), Size: m.Size, Quality: m.Quality, SessionID: m.GetMetadata().GetSessionId(), AgentID: m.GetMetadata().GetAgentId()}
		var total int
		for _, img := range m.InputImages {
			total += len(img.GetData())
			kind := images.Sniff(img.GetData())
			if len(img.GetData()) > 20<<20 || total > 50<<20 || kind == "" || kind != img.GetMediaType() || strings.ContainsAny(img.GetName(), "\r\n") {
				return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("invalid image input"))
			}
			req.Inputs = append(req.Inputs, images.Input{Data: img.GetData(), MediaType: img.GetMediaType(), Name: img.GetName()})
		}
		result, err := generator.GenerateImages(ctx, req)
		if err != nil {
			return nil, err
		}
		out := &llmv1.GenerateImagesResponse{RevisedPrompt: result.RevisedPrompt, Text: result.Text, CostUsd: result.CostUSD, Priced: result.Priced, ServedModel: result.Model}
		for _, img := range result.Images {
			out.Images = append(out.Images, &llmv1.GeneratedImage{Data: img.Data, MediaType: img.MediaType})
		}
		return connect.NewResponse(out), nil
	})
	path := llmv1connect.GatewayServiceStreamMessageProcedure
	mux.Handle(path, connect.NewServerStreamHandler(path, func(ctx context.Context, r *connect.Request[llmv1.StreamMessageRequest], out *connect.ServerStream[llmv1.StreamMessageResponse]) error {
		token, err := b.authorize(ctx, r.Msg)
		if err != nil {
			return err
		}
		if localmodels.IsLocal(r.Msg.Model) {
			return b.localStream(ctx, r.Msg, out)
		}
		stream, err := gw.StreamMessage(ctx, guestRequest(r.Msg, token))
		if err != nil {
			return guestError(err)
		}
		defer stream.Close()
		for stream.Receive() {
			if err := out.Send(stream.Msg()); err != nil {
				return err
			}
		}
		return guestError(stream.Err())
	}, connect.WithReadMaxBytes(brokerMaxBytes)))
}

func (b *guestBroker) listModels(ctx context.Context, _ *connect.Request[llmv1.ListModelsRequest]) (*connect.Response[llmv1.ListModelsResponse], error) {
	if _, _, err := b.identity(ctx); err != nil {
		return nil, err
	}
	if b.server.Base.Gateway == nil {
		return nil, deniedGuest()
	}
	cat, err := b.server.Base.Gateway.Models(ctx)
	if err != nil {
		return nil, guestError(err)
	}
	slots := cat.Slots
	result := &llmv1.ListModelsResponse{Slots: &llmv1.Slots{Main: slots["main"], Small: slots["small"], Title: slots["title"], Plan: slots["plan"], Image: slots["image"], Subagent: slots["subagent"]}}
	for _, model := range cat.Models {
		result.Models = append(result.Models, brokerModel(model))
	}
	for _, model := range cat.ImageModels {
		result.ImageModels = append(result.ImageModels, brokerModel(model))
	}
	return connect.NewResponse(result), nil
}

func brokerModel(m llm.Model) *llmv1.Model {
	c := m.Capabilities
	caps := &llmv1.Capabilities{Thinking: c.Thinking, Images: c.Images, Pdf: c.PDF, ParallelToolCalls: c.ParallelToolCalls, PromptCache: c.PromptCache, DefaultEffort: pbconv.Effort(c.DefaultEffort), SpeedTiers: c.SpeedTiers, CacheTtls: c.CacheTTLs}
	for _, e := range c.Effort {
		caps.Effort = append(caps.Effort, pbconv.Effort(e))
	}
	out := &llmv1.Model{Id: m.ID, DisplayName: m.DisplayName, DisplayId: m.DisplayID, Provider: m.Provider, ProviderName: m.ProviderName, ContextWindow: int64(m.ContextWindow), MaxOutputTokens: int64(m.MaxOutputTokens), Capabilities: caps}
	if p := m.Pricing; p != nil {
		out.Pricing = &llmv1.Pricing{Input: p.Input, Output: p.Output, CacheRead: p.CacheRead, CacheWrite: p.CacheWrite}
	}
	return out
}

func (b *guestBroker) localStream(ctx context.Context, m *llmv1.StreamMessageRequest, out *connect.ServerStream[llmv1.StreamMessageResponse]) error {
	if b.server.Base.Gateway == nil {
		return deniedGuest()
	}
	req := pbconv.FromStreamRequest(m)
	req.Metadata.RequestClass = strings.ToLower(strings.TrimPrefix(m.Metadata.RequestClass.String(), "REQUEST_CLASS_"))
	if t := m.ToolChoice; t != nil {
		req.ToolChoice = &llm.ToolChoice{Type: strings.ToLower(strings.TrimPrefix(t.Mode.String(), "MODE_")), Name: t.ToolName}
	}
	in, err := b.server.Base.Gateway.Stream(ctx, req)
	if err != nil {
		return guestError(err)
	}
	defer in.Close()
	for {
		event, err := in.Next()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return guestError(err)
		}
		msg, err := brokerEvent(event)
		if err != nil {
			return guestError(err)
		}
		if err = out.Send(msg); err != nil {
			return err
		}
	}
}

func brokerEvent(e llm.StreamEvent) (*llmv1.StreamMessageResponse, error) {
	var v struct {
		Index   int32
		Message struct {
			ID, Model string
			Usage     llm.Usage
		}
		Block llm.ContentBlock `json:"content_block"`
		Delta struct {
			Type, Text, Thinking, Signature string
			JSON                            string `json:"partial_json"`
			Stop                            string `json:"stop_reason"`
			Sequence                        string `json:"stop_sequence"`
		}
		Usage   llm.Usage
		Harness llm.HarnessMeta
		llm.RetryInfo
	}
	if err := json.Unmarshal(e.Raw, &v); err != nil {
		return nil, err
	}
	out := &llmv1.StreamMessageResponse{}
	switch e.Type {
	case llm.EventMessageStart:
		out.Event = &llmv1.StreamMessageResponse_MessageStart{MessageStart: &llmv1.MessageStart{Id: v.Message.ID, Model: v.Message.Model, Usage: pbconv.Usage(v.Message.Usage)}}
	case llm.EventContentBlockStart:
		out.Event = &llmv1.StreamMessageResponse_ContentBlockStart{ContentBlockStart: &llmv1.ContentBlockStart{Index: v.Index, Block: pbconv.Block(v.Block)}}
	case llm.EventContentBlockDelta:
		d := &llmv1.ContentBlockDelta{Index: v.Index}
		switch v.Delta.Type {
		case "text_delta":
			d.Delta = &llmv1.ContentBlockDelta_Text{Text: v.Delta.Text}
		case "thinking_delta":
			d.Delta = &llmv1.ContentBlockDelta_Thinking{Thinking: v.Delta.Thinking}
		case "signature_delta":
			d.Delta = &llmv1.ContentBlockDelta_Signature{Signature: v.Delta.Signature}
		case "input_json_delta":
			d.Delta = &llmv1.ContentBlockDelta_InputJson{InputJson: v.Delta.JSON}
		default:
			return nil, errors.New("unsupported model delta")
		}
		out.Event = &llmv1.StreamMessageResponse_ContentBlockDelta{ContentBlockDelta: d}
	case llm.EventContentBlockStop:
		out.Event = &llmv1.StreamMessageResponse_ContentBlockStop{ContentBlockStop: &llmv1.ContentBlockStop{Index: v.Index}}
	case llm.EventMessageDelta:
		out.Event = &llmv1.StreamMessageResponse_MessageDelta{MessageDelta: &llmv1.MessageDelta{StopReason: pbconv.StopReason(v.Delta.Stop), StopSequence: v.Delta.Sequence, Usage: pbconv.Usage(v.Usage)}}
	case llm.EventMessageStop:
		out.Event = &llmv1.StreamMessageResponse_MessageStop{MessageStop: &llmv1.MessageStop{CostUsd: v.Harness.CostUSD, UpstreamModel: v.Harness.UpstreamModel, Retries: int32(v.Harness.Retries)}}
	case llm.EventPing:
		out.Event = &llmv1.StreamMessageResponse_Ping{Ping: &llmv1.Ping{}}
	case llm.EventHarnessRetry:
		out.Event = &llmv1.StreamMessageResponse_Retry{Retry: &llmv1.Retry{Attempt: int32(v.Attempt), MaxRetries: int32(v.MaxRetries), RetryDelayMs: int64(v.RetryDelayMs)}}
	default:
		return nil, errors.New("unsupported model event")
	}
	return out, nil
}

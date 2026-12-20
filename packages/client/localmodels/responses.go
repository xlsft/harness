package localmodels

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/xlsft/harness/packages/client/gateway"
	"github.com/xlsft/harness/packages/client/llm"
)

func (reg *registration) discover(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", resource+"/models", nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+reg.Credentials.Access)
	res, err := planHTTP.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return httpError(res.StatusCode, "ChatGPT", "Cannot load models")
	}
	var catalog struct {
		Models []struct {
			reasoningMetadata
			Slug, Visibility string
			Display          string   `json:"display_name"`
			Context          int      `json:"context_window"`
			Inputs           []string `json:"input_modalities"`
		}
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 8<<20)).Decode(&catalog); err != nil {
		return err
	}
	reg.Models = nil
	for _, m := range catalog.Models {
		if m.Slug == "" || m.Visibility != "list" {
			continue
		}
		model := Model{ID: ModelID(chatGPT, m.Slug), Name: m.Slug, DisplayName: m.Display, ContextWindow: m.Context, Tools: new(true), Vision: new(slices.Contains(m.Inputs, "image"))}
		m.reasoningMetadata.apply(&model, nil)
		if model.DisplayName == "" {
			model.DisplayName = m.Slug
		}
		reg.Models = append(reg.Models, CatalogModel{Model: model, ProviderID: chatGPT, ProviderName: "ChatGPT"})
	}
	if len(reg.Models) == 0 {
		return errors.New("no available ChatGPT models")
	}
	reg.CatalogVersion = catalogVersion
	return nil
}

func responseBody(req *llm.Request, model Model) map[string]any {
	var input []any
	for _, m := range req.Messages {
		for _, b := range m.Content {
			switch b.Type {
			case llm.BlockText:
				if b.Text != "" {
					input = append(input, map[string]any{"role": m.Role, "content": b.Text})
				}
			case llm.BlockImage:
				if b.Source != nil {
					input = append(input, map[string]any{"role": "user", "content": []any{imageInput(b.Source)}})
				}
			case llm.BlockToolUse:
				args := string(b.Input)
				if args == "" {
					args = "{}"
				}
				input = append(input, map[string]any{"type": "function_call", "call_id": b.ID, "name": b.Name, "arguments": args})
			case llm.BlockToolResult:
				output := []any{map[string]string{"type": "input_text", "text": toolResultText(b)}}
				for _, part := range b.Content {
					if part.Type == llm.BlockImage && part.Source != nil {
						output = append(output, imageInput(part.Source))
					}
				}
				input = append(input, map[string]any{"type": "function_call_output", "call_id": b.ToolUseID, "output": output})
			}
		}
	}
	body := map[string]any{"model": model.Name, "instructions": systemText(req), "input": input, "stream": true, "store": false}
	if req.MaxTokens > 0 {
		body["max_output_tokens"] = req.MaxTokens
	}
	if effort := model.effort(req.Effort); effort != "" {
		body["reasoning"] = map[string]string{"effort": effort}
	}
	if len(req.Tools) > 0 {
		tools := make([]any, 0, len(req.Tools))
		for _, t := range req.Tools {
			tools = append(tools, map[string]any{"type": "function", "name": t.Name, "description": t.Description, "parameters": t.InputSchema, "strict": false})
		}
		body["tools"] = tools
		if c := req.ToolChoice; c != nil {
			switch c.Type {
			case "any":
				body["tool_choice"] = "required"
			case "tool":
				body["tool_choice"] = map[string]string{"type": "function", "name": c.Name}
			case "auto", "none":
				body["tool_choice"] = c.Type
			}
		}
	}
	return body
}

func imageInput(s *llm.Source) map[string]string {
	return map[string]string{"type": "input_image", "image_url": "data:" + s.MediaType + ";base64," + s.Data}
}

func (p *Subscription) stream(ctx context.Context, req *llm.Request) (gateway.EventStream, error) {
	model, err := p.Lookup(req.Model)
	if err != nil {
		return nil, err
	}
	token, err := p.access(ctx)
	if err != nil {
		return nil, err
	}
	slug := model.Name
	body, err := postStream(ctx, planHTTP, resource+"/responses", token, responseBody(req, model.Model), "ChatGPT")
	if err != nil {
		return nil, err
	}
	return responsesStream(body, slug), nil
}

type responseEvent struct {
	Type, Delta, Code string
	Index             int `json:"output_index"`
	Item              struct {
		Type, Name, Arguments string
		Call                  string `json:"call_id"`
	}
	Response struct {
		ID    string
		Error struct{ Code string }
		Usage struct {
			Input   int `json:"input_tokens"`
			Output  int `json:"output_tokens"`
			Details struct {
				Cached int `json:"cached_tokens"`
			} `json:"input_tokens_details"`
		}
	}
}

func responsesStream(body io.ReadCloser, model string) *chunkStream {
	em := newEmitter()
	s := &chunkStream{em: em, body: body}
	sc := bufio.NewScanner(body)
	sc.Buffer(make([]byte, 64<<10), 16<<20)
	s.read = func() error {
		for sc.Scan() {
			data, ok := strings.CutPrefix(sc.Text(), "data:")
			if !ok {
				continue
			}
			var e responseEvent
			if err := json.Unmarshal([]byte(data), &e); err != nil {
				return errors.New("invalid ChatGPT response")
			}
			em.start(e.Response.ID, model)
			switch e.Type {
			case "response.output_text.delta", "response.refusal.delta":
				em.delta(llm.BlockText, e.Delta)
			case "response.reasoning_summary_text.delta":
				em.delta(llm.BlockThinking, e.Delta)
			case "response.output_item.done":
				if e.Item.Type == "function_call" {
					if e.Item.Call == "" || e.Item.Name == "" || !json.Valid([]byte(e.Item.Arguments)) {
						return errors.New("invalid ChatGPT tool call")
					}
					em.toolStart(e.Index, e.Item.Call, e.Item.Name)
					em.toolArgs(e.Index, e.Item.Arguments)
				}
			case "response.completed":
				u := e.Response.Usage
				em.finish("", llm.Usage{InputTokens: u.Input - u.Details.Cached, OutputTokens: u.Output, CacheReadInputTokens: u.Details.Cached}, model)
				return io.EOF
			case "response.failed", "response.incomplete", "error":
				code := e.Response.Error.Code
				if code == "" {
					code = e.Code
				}
				switch code {
				case "subscription_sharing_usage_limit_exceeded", "subscription_sharing_usage_unavailable":
					return &llm.APIError{Status: http.StatusTooManyRequests, Type: "quota_exceeded", Message: "Check ChatGPT plan limits in Settings > Usage"}
				}
				return errors.New("ChatGPT response failed or incomplete")
			}
			return nil
		}
		if err := sc.Err(); err != nil {
			return err
		}
		return io.ErrUnexpectedEOF
	}
	return s
}

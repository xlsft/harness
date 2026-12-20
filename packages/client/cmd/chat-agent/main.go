// Command chat-agent runs one restricted Harness turn. The parent owns the
// authenticated gateway and reads requests over private stdio, never a port.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"strings"
	"sync"

	"github.com/xlsft/harness/packages/client/agent"
	"github.com/xlsft/harness/packages/client/documents"
	"github.com/xlsft/harness/packages/client/gateway"
	"github.com/xlsft/harness/packages/client/llm"
	"github.com/xlsft/harness/packages/client/permissions"
	"github.com/xlsft/harness/packages/client/prompts"
	"github.com/xlsft/harness/packages/client/session"
	"github.com/xlsft/harness/packages/client/tools"
)

type turn struct {
	Permissions                  permissions.Source
	AllowWebSearch               bool
	Model, System, Effort, Quote string
	Bundle                       prompts.Bundle
	History                      []llm.Message
	Input                        []llm.ContentBlock
	Files                        []struct {
		Name string
		Data []byte
	}
}
type bridge struct {
	mu  sync.Mutex
	in  *json.Decoder
	out *json.Encoder
}
type stream struct{ in *json.Decoder }

func (s stream) Next() (llm.StreamEvent, error) {
	var event struct {
		Event string
		Data  json.RawMessage
	}
	if err := s.in.Decode(&event); err != nil {
		return llm.StreamEvent{}, err
	}
	if event.Event == "" {
		return llm.StreamEvent{}, io.EOF
	}
	return llm.StreamEvent{Type: event.Event, Raw: event.Data}, nil
}
func (stream) Close() error { return nil }
func (b *bridge) Stream(_ context.Context, r *llm.Request) (gateway.EventStream, error) {
	r.Stream = true
	if err := b.out.Encode(map[string]any{"request": r}); err != nil {
		return nil, err
	}
	return stream{b.in}, nil
}
func (*bridge) Models(context.Context) (*llm.Catalog, error) {
	return nil, errors.New("model selected by server")
}
func (*bridge) CountTokens(context.Context, *llm.Request) (*llm.TokenCount, error) {
	return nil, errors.New("use local estimate")
}

type reader struct {
	name string
	b    *bridge
}

func (t reader) Name() string                { return t.name }
func (reader) ReadOnly(json.RawMessage) bool { return true }
func (t reader) Run(_ context.Context, _ *tools.Env, c tools.Call) tools.Result {
	t.b.mu.Lock()
	defer t.b.mu.Unlock()
	var result struct {
		Text   string
		Failed bool
	}
	if t.b.out.Encode(map[string]any{"tool": t.name, "input": c.Input}) != nil || t.b.in.Decode(&result) != nil || result.Failed {
		return tools.ErrorResult("Read failed")
	}
	return tools.TextResult(documents.Untrusted(t.name, result.Text), nil)
}
func run(ctx context.Context, input io.Reader, output io.Writer) error {
	b := &bridge{in: json.NewDecoder(input), out: json.NewEncoder(output)}
	var t turn
	if err := b.in.Decode(&t); err != nil {
		return err
	}
	registry := tools.NewRegistry()
	for name := range t.Bundle.Tools {
		switch name {
		case "KnowledgeSearch", "KnowledgeRead", "WebSearch", "Skill", "ReadTasks", "ReadProject", "SearchEmoji":
			registry.Register(reader{name, b})
		default:
			return errors.New("unsupported tool")
		}
	}
	if t.Quote != "" {
		t.Input = append(t.Input, llm.TextBlock(documents.Untrusted("Telegram", t.Quote)))
	}
	for _, file := range t.Files {
		text := string(file.Data)
		if documents.IsDocumentPath(file.Name) {
			doc, err := documents.Open(file.Name, file.Data)
			if err != nil {
				return err
			}
			text = strings.Join(doc.Project(), "\n")
		}
		t.Input = append(t.Input, llm.TextBlock(documents.Untrusted(file.Name, string([]rune(text)[:min(60000, len([]rune(text)))]))))
	}
	policy := permissions.Config{DefaultMode: permissions.ModePlan, DisableBypassPermissions: true, Sources: []permissions.Source{t.Permissions}}
	if t.AllowWebSearch {
		policy.Allow = []string{"WebSearch"}
	}
	a := agent.New(agent.Config{
		Gateway: b, Bundle: &t.Bundle, Model: t.Model, SystemPrompt: t.System, Effort: t.Effort,
		Tools: registry, ToolEnv: tools.NewEnv("", ""), Permissions: permissions.New(policy),
		History: session.Conversation{Messages: t.History}, MaxTurns: 12, MaxTokens: 8192,
	})
	result := a.RunTurn(ctx, t.Input)
	if result.IsError || result.Interrupted {
		return errors.New("turn failed")
	}
	return b.out.Encode(map[string]any{
		"answer":     result.Result,
		"usage":      result.Usage,
		"costUsd":    result.CostUSD,
		"durationMs": result.Duration.Milliseconds(),
	})
}
func main() {
	if run(context.Background(), os.Stdin, os.Stdout) != nil {
		os.Exit(1)
	}
}

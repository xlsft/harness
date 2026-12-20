package main

import (
	"bytes"
	"context"
	"strings"
	"testing"
)

const readTurn = `{"model":"test","system":"Answer","quote":"external","input":[{"type":"text","text":"hi"}],"bundle":{"tools":{"KnowledgeSearch":{"description":"read","input_schema":{"type":"object"}}}}}
{"event":"message_start","data":{"type":"message_start","message":{"role":"assistant","id":"one","model":"test","usage":{"input_tokens":35}}}}
{"event":"content_block_start","data":{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t1","name":"KnowledgeSearch","input":{}}}}
{"event":"content_block_stop","data":{"type":"content_block_stop","index":0}}
{"event":"message_delta","data":{"type":"message_delta","delta":{"stop_reason":"tool_use"}}}
{"event":"message_stop","data":{"type":"message_stop","harness":{"cost_usd":0.25}}}
{"text":"found"}
{"event":"message_start","data":{"type":"message_start","message":{"role":"assistant","id":"two","model":"test","usage":{"input_tokens":7}}}}
{"event":"content_block_start","data":{"type":"content_block_start","index":0,"content_block":{"type":"text","text":"hello"}}}
{"event":"content_block_stop","data":{"type":"content_block_stop","index":0}}
{"event":"message_delta","data":{"type":"message_delta","delta":{"stop_reason":"end_turn"}}}
{"event":"message_stop","data":{"type":"message_stop","harness":{"cost_usd":0.25}}}`

func TestReadOnlyBridge(t *testing.T) {
	var output bytes.Buffer
	if err := run(context.Background(), strings.NewReader(readTurn), &output); err != nil {
		t.Fatal(err, output.String())
	}
	for _, part := range []string{`"tool":"KnowledgeSearch"`, "document-content", "found", `"answer":"hello"`, `"input_tokens":42`, `"costUsd":0.5`, `"durationMs":`} {
		if !strings.Contains(output.String(), part) {
			t.Fatal(part, output.String())
		}
	}
	if run(context.Background(), strings.NewReader(`{"bundle":{"tools":{"Bash":{}}}}`), &output) == nil {
		t.Fatal("shell allowed")
	}
}

func TestWebSearchPermission(t *testing.T) {
	for _, tt := range []struct {
		settings string
		allowed  bool
	}{
		{`"allowWebSearch":true`, true},
		{`"allowWebSearch":false`, false},
		{`"allowWebSearch":true,"permissions":{"deny":["WebSearch"]}`, false},
		{`"allowWebSearch":true,"permissions":{"ask":["WebSearch"]}`, false},
		{`"permissions":{"allow":["WebSearch"]}`, true},
	} {
		input := strings.ReplaceAll(readTurn, "KnowledgeSearch", "WebSearch")
		input = "{" + tt.settings + "," + input[1:]
		if !tt.allowed {
			input = strings.Replace(input, "{\"text\":\"found\"}\n", "", 1)
		}
		var out bytes.Buffer
		if err := run(context.Background(), strings.NewReader(input), &out); err != nil {
			t.Fatal(err, out.String())
		}
		if strings.Contains(out.String(), `"tool":"WebSearch"`) != tt.allowed {
			t.Fatal(tt.settings, out.String())
		}
	}
}

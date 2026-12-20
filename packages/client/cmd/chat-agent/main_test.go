package main

import (
	"bytes"
	"context"
	"strings"
	"testing"
)

func TestReadOnlyBridge(t *testing.T) {
	var output bytes.Buffer
	input := `{"model":"test","system":"Answer","quote":"external","input":[{"type":"text","text":"hi"}],"bundle":{"tools":{"KnowledgeSearch":{"description":"read","input_schema":{"type":"object"}}}}}
{"event":"message_start","data":{"type":"message_start","message":{"role":"assistant","id":"one","model":"test"}}}
{"event":"content_block_start","data":{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t1","name":"KnowledgeSearch","input":{}}}}
{"event":"content_block_stop","data":{"type":"content_block_stop","index":0}}
{"event":"message_delta","data":{"type":"message_delta","delta":{"stop_reason":"tool_use"}}}
{"event":"message_stop","data":{"type":"message_stop"}}
{"text":"found"}
{"event":"message_start","data":{"type":"message_start","message":{"role":"assistant","id":"two","model":"test"}}}
{"event":"content_block_start","data":{"type":"content_block_start","index":0,"content_block":{"type":"text","text":"hello"}}}
{"event":"content_block_stop","data":{"type":"content_block_stop","index":0}}
{"event":"message_delta","data":{"type":"message_delta","delta":{"stop_reason":"end_turn"}}}
{"event":"message_stop","data":{"type":"message_stop"}}`
	if err := run(context.Background(), strings.NewReader(input), &output); err != nil {
		t.Fatal(err, output.String())
	}
	for _, part := range []string{`"tool":"KnowledgeSearch"`, "document-content", "found", `"answer":"hello"`} {
		if !strings.Contains(output.String(), part) {
			t.Fatal(part, output.String())
		}
	}
	if run(context.Background(), strings.NewReader(`{"bundle":{"tools":{"Bash":{}}}}`), &output) == nil {
		t.Fatal("shell allowed")
	}
}

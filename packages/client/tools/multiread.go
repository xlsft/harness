package tools

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/xlsft/harness/packages/client/llm"
)

// MultiReadMaxFiles caps one batch. Read's own output and file-size limits apply to every entry.
const MultiReadMaxFiles = 10

// MultiRead reads several files through Read, preserving their order and keeping each result separate.
type MultiRead struct{}

type multiReadInput struct {
	FilePaths []string `json:"file_paths"`
	Offset    *int     `json:"offset,omitempty"`
	Limit     *int     `json:"limit,omitempty"`
	Pages     string   `json:"pages,omitempty"`
}

func (*MultiRead) Name() string                  { return "MultiRead" }
func (*MultiRead) ReadOnly(json.RawMessage) bool { return true }

// PermissionHints makes the agent check every path before any file is read.
func (*MultiRead) PermissionHints(_ context.Context, _ *Env, call Call) PermissionHints {
	var in multiReadInput
	if err := decode(call.Input, &in); err != nil {
		return PermissionHints{}
	}
	return PermissionHints{FilePaths: append([]string(nil), in.FilePaths...)}
}

func (*MultiRead) Run(ctx context.Context, env *Env, call Call) Result {
	var in multiReadInput
	if err := decode(call.Input, &in); err != nil {
		return ErrorResult("%v", err)
	}
	if len(in.FilePaths) == 0 {
		return ErrorResult("InputValidationError: file_paths must contain at least one path")
	}
	if len(in.FilePaths) > MultiReadMaxFiles {
		return ErrorResult("InputValidationError: file_paths accepts at most %d paths, got %d", MultiReadMaxFiles, len(in.FilePaths))
	}

	reader := &Read{}
	var blocks []llm.ContentBlock
	files := make([]map[string]any, 0, len(in.FilePaths))
	succeeded, failed := 0, 0
	for _, path := range in.FilePaths {
		input, _ := json.Marshal(readInput{FilePath: path, Offset: in.Offset, Limit: in.Limit, Pages: in.Pages})
		r := reader.Run(ctx, env, Call{ID: call.ID, Input: input})
		blocks = append(blocks, llm.TextBlock(fmt.Sprintf("--- %s ---\n", path)))
		entry := map[string]any{"path": path}
		if r.IsError {
			msg := "Error: read failed"
			if text, ok := r.Structured.(string); ok {
				msg = text
			}
			entry["error"] = msg
			blocks = append(blocks, llm.TextBlock(msg+"\n"))
			failed++
		} else {
			entry["result"] = r.Structured
			blocks = append(blocks, r.Content...)
			succeeded++
		}
		files = append(files, entry)
		if ctx.Err() != nil {
			return ErrorResult("interrupted")
		}
	}
	r := Result{Content: blocks, Structured: map[string]any{"files": files, "succeeded": succeeded, "failed": failed}, IsError: succeeded == 0}
	r.Summary = fmt.Sprintf("Read %d files", succeeded)
	if failed > 0 {
		r.Summary = fmt.Sprintf("Read %d files (%d failed)", succeeded, failed)
	}
	return r
}

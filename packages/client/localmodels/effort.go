package localmodels

import (
	"slices"

	"github.com/xlsft/harness/packages/client/llm"
)

// Model lists share endpoints but not a schema. Optional extensions must not
// prevent discovery when a server uses the same key for a different shape.
type reasoningMetadata struct {
	Levels    any `json:"supported_reasoning_levels"`
	Default   any `json:"default_reasoning_level"`
	Reasoning any `json:"reasoning"`
	Options   any `json:"reasoning_options"`
}

func (r reasoningMetadata) apply(m *Model, capabilities any) {
	caps, _ := capabilities.(map[string]any)
	reasoning, _ := r.Reasoning.(map[string]any)
	levels, _ := caps["effort"].([]any)
	preferred, _ := caps["default_effort"].(string)
	options, _ := r.Options.([]any)
	for _, item := range options {
		option, _ := item.(map[string]any)
		if values, ok := option["values"].([]any); ok && option["type"] == "effort" {
			levels = values
			preferred, _ = option["default"].(string)
			break
		}
	}
	if supported, ok := reasoning["supported_efforts"].([]any); ok {
		levels = supported
		preferred, _ = reasoning["default_effort"].(string)
	}
	if presets, ok := r.Levels.([]any); ok {
		levels = presets
		preferred, _ = r.Default.(string)
	}
	if levels == nil {
		return
	}
	var names []string
	for _, item := range levels {
		name, _ := item.(string)
		if preset, ok := item.(map[string]any); ok {
			name, _ = preset["effort"].(string)
		}
		names = append(names, name)
	}
	m.Efforts = llm.SupportedEfforts(names)
	m.DefaultEffort = m.effort(preferred)
	if len(m.Efforts) > 0 {
		m.Thinking = new(true)
	}
}

func (m Model) effort(requested string) string {
	if slices.Contains(m.Efforts, requested) {
		return requested
	}
	return ""
}

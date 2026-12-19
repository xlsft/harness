package localmodels

import (
	"encoding/json"
	"testing"

	"github.com/xlsft/harness/packages/client/llm"
)

func TestAdvertisedEffort(t *testing.T) {
	var show ollamaShow
	if err := json.Unmarshal([]byte(`{"reasoning_options":[{"type":"effort","values":["high","unknown","low"],"default":"medium"}]}`), &show); err != nil {
		t.Fatal(err)
	}
	var model Model
	show.reasoningMetadata.apply(&model, nil)
	if model.DefaultEffort != "" || len(model.Efforts) != 2 {
		t.Fatal(model)
	}
	request := &llm.Request{Effort: "high"}
	if buildOllamaRequest(request, model, false).Think != "high" {
		t.Fatal("missing native effort")
	}
	request.Effort = "medium"
	if buildOpenAIRequest(request, model, false, false).Effort != "" || responseBody(request, model)["reasoning"] != nil {
		t.Fatal("sent unadvertised level")
	}
	if buildOllamaRequest(request, model, false).Think != false {
		t.Fatal("lost boolean thinking")
	}
}

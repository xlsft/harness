package localmodels

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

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

func TestUpgradeSubscriptionCatalog(t *testing.T) {
	calls := 0
	r := testPlans(t, func(req *http.Request) string {
		calls++
		if req.URL.String() != resource+"/models" {
			t.Fatal(req.URL)
		}
		if calls == 1 {
			return `{"models":[]}`
		}
		return `{"models":[{"slug":"gpt","visibility":"list","supported_reasoning_levels":[{"effort":"high"}],"default_reasoning_level":"high"}]}`
	})
	if err := r.Plan.update(t.Context(), func(reg *registration) error {
		reg.Credentials.Access = "token"
		reg.Expires = time.Now().Add(time.Hour)
		reg.Models = []CatalogModel{{Model: Model{Name: "gpt"}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"", "high", "high"} {
		models := r.Plan.models(t.Context())
		if len(models) != 1 || models[0].DefaultEffort != want {
			t.Fatal(models)
		}
	}
	if calls != 2 {
		t.Fatal(calls)
	}
}

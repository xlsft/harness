package server

import (
	"testing"

	"github.com/xlsft/harness/packages/client/agent"
	"github.com/xlsft/harness/packages/client/auth"
	"github.com/xlsft/harness/packages/client/bootstrap"
	connectgw "github.com/xlsft/harness/packages/client/gateway/connectgw"
	fg "github.com/xlsft/harness/packages/client/internal/fakegateway"
	"github.com/xlsft/harness/packages/client/llm"
	"github.com/xlsft/harness/packages/client/prompts"
	"github.com/xlsft/harness/packages/client/tools"
)

func bestOfTestSession(t *testing.T, answer string) (*bootstrap.Session, *fg.Server) {
	t.Helper()
	srv, url := fg.Start(t, func(_ int, _ *llm.Request) fg.Reply {
		return fg.Reply{Events: fg.Message("plan", fg.Text(answer))}
	})
	srv.Models = []string{"main", "small"}
	sess := &bootstrap.Session{ID: "bestof-test", Gateway: connectgw.New(url, nil, auth.StaticToken("hat_test")), Agent: agent.New(agent.Config{Model: "main", Bundle: &prompts.Bundle{}, Tools: tools.NewRegistry()})}
	sess.SetCatalog(&llm.Catalog{Slots: map[string]string{"small": "small"}})
	return sess, srv
}

func TestParseBestOfUsesSmallModelAndValidatedVariants(t *testing.T) {
	sess, srv := bestOfTestSession(t, `{"count":3,"prompts":["\u0421\u0434\u0435\u043b\u0430\u0439 A","\u0421\u0434\u0435\u043b\u0430\u0439 B","\u0421\u0434\u0435\u043b\u0430\u0439 C"]}`)
	plan, err := parseBestOf(t.Context(), sess, "сделай 3 варианта исправления парсера")
	if err != nil || plan.Count != 3 || len(plan.Prompts) != 3 {
		t.Fatalf("plan = %+v, %v", plan, err)
	}
	reqs := srv.Requests()
	if len(reqs) == 0 {
		t.Fatal("small parser request missing")
	}
	asked := reqs[len(reqs)-1]
	if asked.Model != "small" || len(asked.Tools) != 0 {
		t.Fatalf("small parser request: %+v", asked)
	}
}

func TestParseBestOfRejectsInvalidResponses(t *testing.T) {
	for _, answer := range []string{
		`not json`,
		`{"count":1,"prompts":["one"]}`,
		`{"count":2,"prompts":["same","same"]}`,
		`{"count":2,"prompts":["one"]}`,
	} {
		t.Run(answer, func(t *testing.T) {
			sess, _ := bestOfTestSession(t, answer)
			if _, err := parseBestOf(t.Context(), sess, "two attempts"); err == nil {
				t.Fatalf("invalid parser response was accepted: %s", answer)
			}
		})
	}
}

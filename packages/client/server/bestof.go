package server

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"connectrpc.com/connect"

	"github.com/xlsft/harness/packages/client/bootstrap"
	"github.com/xlsft/harness/packages/client/gateway"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	relayv1 "github.com/xlsft/harness/packages/client/gen/harness/relay/v1"
	"github.com/xlsft/harness/packages/client/llm"
	"github.com/xlsft/harness/packages/client/pbconv"
)

const bestOfInstruction = "Parse a Best-of-N coding request into JSON only: {\"count\":2,\"prompts\":[\"...\",\"...\"]}. " +
	"Count is 2 to 5. Write exactly count different optimized prompts for the SAME task, preserving the user's language and all requirements. " +
	"Each attempt gets its own prompt; do not invent different products or omit constraints. No Markdown, explanation, or extra fields."

var bestOfRetry = gateway.RetryPolicy{MaxRetries: 0}

type bestOfPlan struct {
	Count   int      `json:"count"`
	Prompts []string `json:"prompts"`
}

func runBestOf(ctx context.Context, s *Server, ls *liveSession, args string) slashOutcome {
	if strings.TrimSpace(args) == "" {
		return slashError("usage: /bestof <task; the small model chooses the attempt count and optimized prompt variants>")
	}
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	plan, err := parseBestOf(ctx, ls.sess, args)
	if err != nil {
		return slashError("Could not parse Best-of-N: %s", err)
	}
	if modeToProto(ls.sess.Permissions.Mode()) == agentv1.PermissionMode_PERMISSION_MODE_BYPASS_PERMISSIONS {
		return slashError("bypassPermissions cannot be used for attempts")
	}
	res, err := (&localAttemptsService{s}).StartLocalAttempts(ctx, connect.NewRequest(&relayv1.StartLocalAttemptsRequest{Request: &relayv1.StartAttemptsRequest{
		Count: int32(plan.Count), Prompt: plan.Prompts[0], Prompts: plan.Prompts, Cwd: ls.sess.Dir(), Model: ls.sess.Agent.Model(), Effort: pbconv.Effort(ls.sess.Agent.Effort()), PermissionMode: modeToProto(ls.sess.Permissions.Mode()),
	}}))
	if err != nil {
		return slashError("Could not start attempts: %s", connectMessage(err))
	}
	group := res.Msg.GetGroup()
	return slashOutcome{text: fmt.Sprintf("Started %d attempts.", len(group.GetAttempts())), action: agentv1.SlashCommandResult_ACTION_OPEN_ATTEMPTS, attemptGroup: group.GetId()}
}

func parseBestOf(ctx context.Context, sess *bootstrap.Session, args string) (bestOfPlan, error) {
	model := sess.Agent.Model()
	if cat := sess.CatalogSnapshot(); cat != nil && cat.Slots["small"] != "" {
		model = cat.Slots["small"]
	}
	resp, _, err := gateway.Send(ctx, sess.Gateway, &llm.Request{
		Model: model, MaxTokens: 1200,
		System:   []llm.SystemBlock{{Type: "text", Text: bestOfInstruction}},
		Messages: []llm.Message{{Role: llm.RoleUser, Content: []llm.ContentBlock{llm.TextBlock(args)}}},
		Stream:   true,
		Metadata: &llm.Metadata{SessionID: sess.ID, RequestClass: "auxiliary"},
	}, nil, &bestOfRetry)
	if err != nil {
		return bestOfPlan{}, err
	}
	text := strings.TrimSpace(resp.Message.Text())
	text = strings.TrimPrefix(text, "```json")
	text = strings.TrimPrefix(text, "```")
	text = strings.TrimSuffix(text, "```")
	var plan bestOfPlan
	if err := json.Unmarshal([]byte(strings.TrimSpace(text)), &plan); err != nil {
		return bestOfPlan{}, fmt.Errorf("the small model returned invalid JSON")
	}
	if plan.Count < 2 || plan.Count > 5 || len(plan.Prompts) != plan.Count {
		return bestOfPlan{}, fmt.Errorf("expected 2 to 5 prompts with an exact count")
	}
	seen := map[string]bool{}
	for i, prompt := range plan.Prompts {
		plan.Prompts[i] = strings.TrimSpace(prompt)
		if plan.Prompts[i] == "" {
			return bestOfPlan{}, fmt.Errorf("attempt %d has an empty prompt", i+1)
		}
		if seen[plan.Prompts[i]] {
			return bestOfPlan{}, fmt.Errorf("attempt prompts must be different")
		}
		seen[plan.Prompts[i]] = true
	}
	return plan, nil
}

package localmodels

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/xlsft/harness/packages/client/gateway"
	"github.com/xlsft/harness/packages/client/llm"
)

type planDefinition struct {
	id, name, base, keyURL string
}

const huggingFace = "huggingface"

// Only these fixed destinations can receive a personal key. The frontend never supplies an endpoint.
var plans = []planDefinition{
	{"kimi-code-global", "Kimi Code Global", "https://api.kimi.ai/coding/v1", "https://www.kimi.ai/code/console"},
	{"kimi-code", "Kimi Code China", "https://api.kimi.com/coding/v1", "https://www.kimi.com/code/console"},
	{"zai-coding", "Z.ai GLM Coding Plan", "https://api.z.ai/api/coding/paas/v4", "https://z.ai/manage-apikey/apikey-list"},
	{huggingFace, "Hugging Face", "https://router.huggingface.co/v1", "https://huggingface.co/settings/tokens"},
	{"minimax-plan", "MiniMax Token Plan", "https://api.minimax.io/v1", "https://platform.minimax.io/subscribe/token-plan"},
	{"ollama-cloud", "Ollama Cloud", "https://ollama.com/v1", "https://ollama.com/settings/keys"},
}

func findPlan(id string) (planDefinition, bool) {
	for _, plan := range plans {
		if plan.id == id {
			return plan, true
		}
	}
	return planDefinition{}, false
}

// SetPlanPolicy evaluates the managed allowlist separately for each subscription.
func (r *Registry) SetPlanPolicy(allowed func(...string) bool) {
	policy := map[string]bool{chatGPT: allowed("openai", chatGPT)}
	for _, plan := range plans {
		policy[plan.id] = allowed(plan.id)
	}
	r.planPolicy.Store(&policy)
}

func (r *Registry) planAllowed(id string) bool {
	policy := r.planPolicy.Load()
	return policy == nil || (*policy)[id]
}

func (p *Subscription) forPlan(plan planDefinition) *Subscription {
	if p == nil {
		return nil
	}
	child := *p
	child.provider = plan.id
	child.path = strings.TrimSuffix(p.path, ".json") + "." + plan.id + ".json"
	return &child
}

// ForModel resolves a subscription namespace even when access is disabled.
func (p *Subscription) ForModel(id string) (*Subscription, bool) {
	provider, _, _ := ParseModelID(id)
	if provider == chatGPT {
		return p, true
	}
	plan, ok := findPlan(provider)
	if !ok {
		return nil, false
	}
	return p.forPlan(plan), true
}

// PlanStatus contains display metadata only.
type PlanStatus struct {
	ID, Name, KeyURL           string
	OAuth, Connected, Disabled bool
	ModelCount                 int
}

// Plans lists device connections without retrieving secrets from the keychain.
func (p *Subscription) Plans() ([]PlanStatus, error) {
	var result []PlanStatus
	for _, plan := range plans {
		child := p.forPlan(plan)
		status := PlanStatus{ID: plan.id, Name: plan.name, KeyURL: plan.keyURL, Disabled: child.Disabled()}
		if child != nil {
			reg, err := child.metadata()
			if err != nil {
				return nil, err
			}
			status.Connected = reg.connected()
			status.ModelCount = len(reg.Models)
			status.OAuth = plan.id == huggingFace && child.hfClient != ""
		}
		result = append(result, status)
	}
	return result, nil
}

var errPlan = errors.New("check the subscription key and model access")

// ConnectPlan discovers models before saving a credential for this user and provider.
func (p *Subscription) ConnectPlan(ctx context.Context, id string, key *string, launch func(string) error) error {
	plan, ok := findPlan(id)
	if !ok {
		return errPlan
	}
	child := p.forPlan(plan)
	if child.Disabled() {
		return ErrDisabledByPolicy
	}
	var next registration
	if key == nil {
		if id != huggingFace || child.hfClient == "" {
			return errPlan
		}
		if err := child.authorizeHF(ctx, &next, launch); err != nil {
			return err
		}
	} else {
		value := strings.TrimSpace(*key)
		if value == "" || strings.ContainsAny(value, " \r\n\t") || (id == "minimax-plan" && !strings.HasPrefix(value, "sk-cp")) {
			return errPlan
		}
		next.Credentials.Access = value
	}
	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	probe := prober{http: planHTTP}
	if id == huggingFace && key != nil {
		if _, err := probe.getJSON(ctx, "https://huggingface.co/api/whoami-v2", next.Credentials.Access, nil); err != nil {
			return errPlan
		}
	}
	if err := next.discoverPlan(ctx, plan); err != nil {
		return err
	}
	return child.update(ctx, func(current *registration) error {
		if child.Disabled() {
			return ErrDisabledByPolicy
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if current.connected() {
			return errors.New("subscription already connected")
		}
		*current = next
		return nil
	})
}

func (next *registration) discoverPlan(ctx context.Context, plan planDefinition) error {
	id := plan.id
	probe := prober{http: planHTTP}
	cfg := ProviderConfig{ID: id, Name: plan.name, Kind: KindCustom, BaseURL: plan.base}
	result, err := probe.probeOpenAI(ctx, cfg, next.Credentials.Access)
	if err != nil {
		return errPlan
	}
	next.Models = nil
	for _, m := range result.models {
		if m.Name == "" || (id == "minimax-plan" && (!strings.HasPrefix(m.Name, "MiniMax-M") || strings.Contains(strings.ToLower(m.Name), "highspeed"))) {
			continue
		}
		m.ID = ModelID(id, m.Name)
		m.DisplayName = m.Name
		m.Tools = new(true)
		next.Models = append(next.Models, CatalogModel{Model: m, ProviderID: id, ProviderName: plan.name})
	}
	if len(next.Models) == 0 {
		return errPlan
	}
	next.CatalogVersion = catalogVersion
	return nil
}

// DisconnectPlan forgets the device credential without deleting the user's upstream API key.
func (p *Subscription) DisconnectPlan(ctx context.Context, id string) error {
	plan, ok := findPlan(id)
	if !ok || p == nil {
		return errPlan
	}
	return p.forPlan(plan).update(ctx, func(reg *registration) error { *reg = registration{}; return nil })
}

func (p *Subscription) streamPlan(ctx context.Context, req *llm.Request, plan planDefinition) (gateway.EventStream, error) {
	if p.Disabled() {
		return nil, ErrDisabledByPolicy
	}
	model, err := p.Lookup(req.Model)
	if err != nil {
		return nil, errPlan
	}
	reg, err := p.load()
	if err != nil || reg.Credentials.Access == "" {
		return nil, errPlan
	}
	if plan.id == huggingFace && reg.Client != "" && !reg.Expires.IsZero() && time.Until(reg.Expires) < time.Minute {
		reg, err = p.refreshHF(ctx)
		if err != nil {
			return nil, err
		}
	}
	if p.Disabled() {
		return nil, ErrDisabledByPolicy
	}
	replayThinking := plan.id == "kimi-code" || plan.id == "kimi-code-global" || plan.id == "minimax-plan" || plan.id == "zai-coding"
	payload := buildOpenAIRequest(req, model.Model, true, replayThinking)
	started := p.registry.now()
	body, err := postStream(ctx, planHTTP, plan.base+"/chat/completions", reg.Credentials.Access, payload, plan.name)
	if err != nil {
		var api *llm.APIError
		if errors.As(err, &api) {
			return nil, httpError(api.Status, plan.name, http.StatusText(api.Status))
		}
		return nil, err
	}
	return openAIStream(body, model.Name, func(err error, u llm.Usage, stop string) {
		p.registry.record(req, ProviderConfig{ID: plan.id}, model.Model, u, stop, err, started)
	}), nil
}

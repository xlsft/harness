package settings

import (
	"encoding/json"
	"slices"
	"strings"

	commonv1 "github.com/xlsft/harness/packages/client/gen/harness/common/v1"
	syncv1 "github.com/xlsft/harness/packages/client/gen/harness/sync/v1"
	"github.com/xlsft/harness/packages/client/permissions"
	"github.com/xlsft/harness/packages/client/selfupdate"
)

// PolicyManaged merges the org POLICY documents into what the organization imposes: the view frontends show as "set by your
// administrator", and the allowlists the client applies where only it can (a repository's .mcp.json, local models, agents
// it starts itself). Session settings take the rest from the same documents through the "policy" level. Lists of rules add
// up, allowlists intersect, and a restriction in any document stands.
func PolicyManaged(docs []*syncv1.Document) permissions.ManagedPolicy {
	var m permissions.ManagedPolicy
	for _, d := range docs {
		if d.GetScope() != commonv1.Scope_SCOPE_ORG {
			continue
		}
		var raw struct {
			MaxAttempts         json.RawMessage `json:"maxAttempts"`
			MaxParallelAttempts json.RawMessage `json:"maxParallelAttempts"`
			AttemptBudgetUSD    json.RawMessage `json:"attemptBudgetUsd"`
			Permissions         struct {
				Allow []string `json:"allow"`
				Ask   []string `json:"ask"`
				Deny  []string `json:"deny"`
			} `json:"permissions"`
			ManagedOnly bool `json:"allowManagedPermissionRulesOnly"`
			Sandbox     struct {
				Enabled      *bool `json:"enabled"`
				AllowOutside *bool `json:"allowOutside"`
			} `json:"sandbox"`
			AllowedProviders *[]string       `json:"allowedProviders"`
			DisablePersonal  bool            `json:"disablePersonalProviders"`
			AllowedMcp       *[]string       `json:"allowedMcpServers"`
			DisableLocal     json.RawMessage `json:"disableLocalModels"`
			AllowedSkills    *[]string       `json:"allowedSkills"`
			BlockedSkills    []string        `json:"blockedSkills"`
			NoSkillSearch    bool            `json:"disableExternalSkillSearch"`
			DeferTools       *bool           `json:"deferBuiltinTools"`
			MinClient        string          `json:"minimumClientVersion"`
			MaxClient        string          `json:"maximumClientVersion"`
			ReleaseChannel   string          `json:"releaseChannel"`
		}
		if json.Unmarshal([]byte(d.GetContent()), &raw) != nil {
			continue
		}
		m.MaxAttempts = policyLimit(m.MaxAttempts, raw.MaxAttempts)
		m.MaxParallelAttempts = policyLimit(m.MaxParallelAttempts, raw.MaxParallelAttempts)
		m.AttemptBudgetUSD = policyLimit(m.AttemptBudgetUSD, raw.AttemptBudgetUSD)
		m.AllowRules = appendNew(m.AllowRules, raw.Permissions.Allow)
		m.AskRules = appendNew(m.AskRules, raw.Permissions.Ask)
		m.DenyRules = appendNew(m.DenyRules, raw.Permissions.Deny)
		m.ManagedRulesOnly = m.ManagedRulesOnly || raw.ManagedOnly
		m.SandboxRequired = m.SandboxRequired || (raw.Sandbox.Enabled != nil && *raw.Sandbox.Enabled)
		m.SandboxOutsideRefused = m.SandboxOutsideRefused || (raw.Sandbox.AllowOutside != nil && !*raw.Sandbox.AllowOutside)
		m.PersonalProvidersDisabled = m.PersonalProvidersDisabled || raw.DisablePersonal
		if raw.AllowedProviders != nil {
			m.AllowedProviders = intersect(m.RestrictProviders, m.AllowedProviders, *raw.AllowedProviders)
			m.RestrictProviders = true
		}
		if raw.AllowedMcp != nil {
			m.AllowedMcpServers = intersect(m.RestrictMcpServers, m.AllowedMcpServers, *raw.AllowedMcp)
			m.RestrictMcpServers = true
		}
		m.LocalModelsDisabled = m.LocalModelsDisabled || disableFlag(raw.DisableLocal)
		if raw.AllowedSkills != nil {
			m.AllowedSkills = intersect(m.RestrictSkills, m.AllowedSkills, *raw.AllowedSkills)
			m.RestrictSkills = true
		}
		m.BlockedSkills = appendNew(m.BlockedSkills, raw.BlockedSkills)
		m.ExternalSkillSearchDisabled = m.ExternalSkillSearchDisabled || raw.NoSkillSearch
		// Off in any document wins: it keeps every tool definition in front of the model.
		if raw.DeferTools != nil && (m.DeferBuiltinTools == nil || !*raw.DeferTools) {
			v := *raw.DeferTools
			m.DeferBuiltinTools = &v
		}
		// The strictest bounds win: the highest minimum, the lowest maximum. A bound that isn't a version is ignored.
		if v := normVersion(raw.MinClient); v != "" {
			if c, _ := selfupdate.Compare(v, m.MinClientVersion); m.MinClientVersion == "" || c > 0 {
				m.MinClientVersion = v
			}
		}
		if v := normVersion(raw.MaxClient); v != "" {
			if c, _ := selfupdate.Compare(v, m.MaxClientVersion); m.MaxClientVersion == "" || c < 0 {
				m.MaxClientVersion = v
			}
		}
		// Stable in any document wins: one policy must not make another policy's machines install RCs.
		switch raw.ReleaseChannel {
		case "stable":
			m.ReleaseChannel = "stable"
		case "prerelease":
			if m.ReleaseChannel != "stable" {
				m.ReleaseChannel = "prerelease"
			}
		}
	}
	m.DisabledModes = PolicyDisabledModes(docs)
	return m
}

func normVersion(v string) string {
	v = strings.TrimPrefix(strings.TrimSpace(v), "v")
	if !selfupdate.Valid(v) {
		return ""
	}
	return v
}

func intersect(restricted bool, have, other []string) []string {
	if !restricted {
		return append([]string{}, other...)
	}
	out := []string{}
	for _, s := range have {
		if slices.Contains(other, s) {
			out = append(out, s)
		}
	}
	return out
}

func policyLimit[T int32 | float64](a T, raw json.RawMessage) T {
	var b T
	if json.Unmarshal(raw, &b) != nil {
		return a
	}
	if b > 0 && (a == 0 || b < a) {
		return b
	}
	return a
}

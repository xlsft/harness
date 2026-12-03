package permissions

import (
	"slices"
	"strings"
)

// ManagedPolicy is what the organization's managed policy imposes (settings.PolicyManaged), kept with the live mode policy.
// The zero value imposes nothing.
type ManagedPolicy struct {
	AllowRules, AskRules, DenyRules []string
	ManagedRulesOnly                bool
	SandboxRequired                 bool
	SandboxOutsideRefused           bool
	DisabledModes                   []string
	RestrictProviders               bool
	AllowedProviders                []string
	PersonalProvidersDisabled       bool
	RestrictMcpServers              bool
	AllowedMcpServers               []string
	LocalModelsDisabled             bool
	RestrictSkills                  bool
	AllowedSkills, BlockedSkills    []string
	ExternalSkillSearchDisabled     bool
	// DeferBuiltinTools forces the deferral of built-in tool definitions on or off (nil: the user chooses).
	DeferBuiltinTools *bool
	// ChatAppsDisabled and RemoteStartsDisabled: chat apps start no sessions, and no session starts here through the relay
	// (docs/design/chat.md). The server enforces both; the client stops offering remote starts.
	ChatAppsDisabled     bool
	RemoteStartsDisabled bool
	// MinClientVersion and MaxClientVersion bound the client versions allowed (X.Y.Z); "" is no bound (selfupdate.Bounds).
	MinClientVersion, MaxClientVersion string
	// ReleaseChannel is stable or prerelease; empty means stable.
	ReleaseChannel string
}

// Active reports whether it imposes anything.
func (m ManagedPolicy) Active() bool {
	return len(m.AllowRules)+len(m.AskRules)+len(m.DenyRules)+len(m.DisabledModes) > 0 || m.ManagedRulesOnly || m.SandboxRequired ||
		m.SandboxOutsideRefused || m.RestrictProviders || m.PersonalProvidersDisabled || m.RestrictMcpServers || m.LocalModelsDisabled || m.RestrictSkills || len(m.BlockedSkills) > 0 || m.ExternalSkillSearchDisabled || m.DeferBuiltinTools != nil ||
		m.ChatAppsDisabled || m.RemoteStartsDisabled ||
		m.MinClientVersion != "" || m.MaxClientVersion != "" || m.ReleaseChannel != ""
}

// SkillAllowed reports whether a skill or command of this name may run. "kit:*" in a list names all of a plugin.
func (m ManagedPolicy) SkillAllowed(name string) bool {
	if slices.ContainsFunc(m.BlockedSkills, func(p string) bool { return skillPatternMatches(p, name) }) {
		return false
	}
	return !m.RestrictSkills || slices.ContainsFunc(m.AllowedSkills, func(p string) bool { return skillPatternMatches(p, name) })
}

func skillPatternMatches(pattern, name string) bool {
	if prefix, ok := strings.CutSuffix(pattern, "*"); ok {
		return strings.HasPrefix(name, prefix)
	}
	return pattern == name
}

// McpServerAllowed reports whether an MCP server of this name may be used.
func (m ManagedPolicy) McpServerAllowed(name string) bool {
	return !m.RestrictMcpServers || slices.Contains(m.AllowedMcpServers, name)
}

// ProviderAllowed reports whether a provider the client talks to itself may be used, by any of its names: "local" for
// local models, "acp" or "acp:<id>" for an external agent. The server applies the list to its own providers.
func (m ManagedPolicy) ProviderAllowed(names ...string) bool {
	if !m.RestrictProviders {
		return true
	}
	for _, n := range names {
		if slices.Contains(m.AllowedProviders, n) {
			return true
		}
	}
	return false
}

// SetManaged records what the policy documents impose beyond modes and the sandbox.
func (p *ModePolicy) SetManaged(m ManagedPolicy) {
	p.mu.Lock()
	p.managed = m
	subs := make([]func(), 0, len(p.managedSubs))
	for _, f := range p.managedSubs {
		subs = append(subs, f)
	}
	p.mu.Unlock()
	for _, f := range subs {
		f()
	}
}

// OnManagedChange registers f, called after every SetManaged. The returned func unregisters it.
func (p *ModePolicy) OnManagedChange(f func()) func() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.managedSubs == nil {
		p.managedSubs = map[int]func(){}
	}
	p.subID++
	id := p.subID
	p.managedSubs[id] = f
	return func() {
		p.mu.Lock()
		delete(p.managedSubs, id)
		p.mu.Unlock()
	}
}

// Managed returns what SetManaged recorded. Nil-safe.
func (p *ModePolicy) Managed() ManagedPolicy {
	if p == nil {
		return ManagedPolicy{}
	}
	p.mu.RLock()
	defer p.mu.RUnlock()
	return p.managed
}

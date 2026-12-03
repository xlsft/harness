package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"

	"github.com/xlsft/harness/packages/client/bootstrap"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	commonv1 "github.com/xlsft/harness/packages/client/gen/harness/common/v1"
	syncv1 "github.com/xlsft/harness/packages/client/gen/harness/sync/v1"
	"github.com/xlsft/harness/packages/client/sandbox"
	"github.com/xlsft/harness/packages/client/settings"
	"github.com/xlsft/harness/packages/client/syncclient"
)

// User preferences live in the user's synced settings document (scope USER, kind SETTINGS, key "settings"):
// sessions read them through the settings hierarchy like every other settings key, on every machine of the
// user. Get and Update read and write that document on the server; Update merges its keys into the document
// with a version check, keeping every other key as it is.

// PreferenceDocs is the part of harness.sync.v1.SyncService that reads and writes the user's settings document
// (implemented by *syncclient.Client).
type PreferenceDocs interface {
	GetDocument(ctx context.Context, req *syncv1.GetDocumentRequest) (*syncv1.GetDocumentResponse, error)
	PutDocument(ctx context.Context, req *syncv1.PutDocumentRequest) (*syncv1.PutDocumentResponse, error)
}

// preferenceAttempts bounds the read-merge-write rounds of UpdateUserPreferences on version conflicts.
const preferenceAttempts = 3

var userSettingsRef = &syncv1.DocumentRef{Scope: commonv1.Scope_SCOPE_USER, Kind: syncv1.DocumentKind_DOCUMENT_KIND_SETTINGS, Key: settings.UserSettingsKey}

func (s *Server) GetUserPreferences(ctx context.Context, _ *connect.Request[agentv1.GetUserPreferencesRequest]) (*connect.Response[agentv1.GetUserPreferencesResponse], error) {
	if s.Preferences == nil {
		return connect.NewResponse(&agentv1.GetUserPreferencesResponse{Preferences: s.withManagedPolicy(preferencesOf(nil))}), nil
	}
	ctx, cancel := context.WithTimeout(ctx, sessionSyncTimeout)
	defer cancel()
	doc, err := s.userSettings(ctx)
	if err != nil {
		return nil, syncError(err)
	}
	return connect.NewResponse(&agentv1.GetUserPreferencesResponse{Preferences: s.withManagedPolicy(preferencesOf(doc))}), nil
}

// withManagedPolicy adds what the organization imposes, which no preference can change.
func (s *Server) withManagedPolicy(p *agentv1.UserPreferences) *agentv1.UserPreferences {
	m := s.Base.ModePolicy.Managed()
	channel := m.ReleaseChannel
	if channel == "" {
		channel = "stable"
	}
	p.ManagedPolicy = &agentv1.ManagedPolicyView{
		Active: m.Active(), AllowRules: m.AllowRules, AskRules: m.AskRules, DenyRules: m.DenyRules, ManagedRulesOnly: m.ManagedRulesOnly,
		SandboxRequired: m.SandboxRequired, SandboxOutsideRefused: m.SandboxOutsideRefused, DisabledModes: m.DisabledModes,
		RestrictProviders: m.RestrictProviders, AllowedProviders: m.AllowedProviders, PersonalProvidersDisabled: m.PersonalProvidersDisabled,
		RestrictMcpServers: m.RestrictMcpServers, AllowedMcpServers: m.AllowedMcpServers, LocalModelsDisabled: m.LocalModelsDisabled,
		RestrictSkills: m.RestrictSkills, AllowedSkills: m.AllowedSkills, BlockedSkills: m.BlockedSkills, ExternalSkillSearchDisabled: m.ExternalSkillSearchDisabled,
		DeferBuiltinTools: m.DeferBuiltinTools,
		ChatAppsDisabled:  m.ChatAppsDisabled, RemoteStartsDisabled: m.RemoteStartsDisabled,
		MinClientVersion: m.MinClientVersion, MaxClientVersion: m.MaxClientVersion, ReleaseChannel: channel,
	}
	if m.DeferBuiltinTools != nil {
		p.DeferBuiltinTools = *m.DeferBuiltinTools
	}
	// Plugin UI is the plugin store's part of the same documents.
	pp := bootstrap.PluginStore().Policy()
	v := p.ManagedPolicy
	v.PluginUiDisabled, v.PluginUiNetworkDisabled = pp.UIDisabled, pp.UINetworkDisabled
	v.Active = v.Active || pp.UIDisabled || pp.UINetworkDisabled
	return p
}

func (s *Server) UpdateUserPreferences(ctx context.Context, req *connect.Request[agentv1.UpdateUserPreferencesRequest]) (*connect.Response[agentv1.UpdateUserPreferencesResponse], error) {
	if s.Preferences == nil {
		return nil, connect.NewError(connect.CodeFailedPrecondition, errors.New("preferences are stored on the harness server; this client is not connected to one"))
	}
	set := map[string]any{}
	if req.Msg.CompactIdleSessions != nil {
		set[settings.KeyCompactIdleSessions] = req.Msg.GetCompactIdleSessions()
	}
	if req.Msg.Contribution != nil {
		set[settings.KeyContribution] = req.Msg.GetContribution()
	}
	if req.Msg.AutoCompactPct != nil {
		n := int(req.Msg.GetAutoCompactPct())
		if !settings.ValidAutoCompactPct(n) {
			return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("auto-compaction threshold must be 25, 50, 75 or 95"))
		}
		set[settings.KeyAutoCompactPct] = n
	}
	if req.Msg.AutoMemoryEnabled != nil {
		set[settings.KeyAutoMemoryEnabled] = req.Msg.GetAutoMemoryEnabled()
	}
	if req.Msg.DeferBuiltinTools != nil {
		if s.Base.ModePolicy.Managed().DeferBuiltinTools != nil {
			return nil, connect.NewError(connect.CodeFailedPrecondition, errors.New("your organization's policy sets whether built-in tools are deferred"))
		}
		set[settings.KeyDeferBuiltinTools] = req.Msg.GetDeferBuiltinTools()
	}
	if req.Msg.LspEnabled != nil {
		set[settings.KeyLSPEnabled] = req.Msg.GetLspEnabled()
	}
	if req.Msg.LspDiagnostics != nil {
		set[settings.KeyLSPDiagnostics] = req.Msg.GetLspDiagnostics()
	}
	if req.Msg.LspDiagnosticsStartServer != nil {
		set[settings.KeyLSPDiagnosticsStartServer] = req.Msg.GetLspDiagnosticsStartServer()
	}
	if req.Msg.IdeDiffs != nil {
		set[settings.KeyIDEDiffs] = req.Msg.GetIdeDiffs()
	}
	if req.Msg.IdeReviewAllEdits != nil {
		set[settings.KeyIDEReviewAllEdits] = req.Msg.GetIdeReviewAllEdits()
	}
	if req.Msg.SchedulesEnabled != nil {
		set[settings.KeySchedulesEnabled] = req.Msg.GetSchedulesEnabled()
		defer s.scheduler().forgetPreference()
	}
	if req.Msg.ProjectMaxWorkers != nil {
		n := int(req.Msg.GetProjectMaxWorkers())
		if !settings.ValidProjectMaxWorkers(n) {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("workers of a project run must be between 1 and %d", settings.MaxProjectMaxWorkers))
		}
		set[settings.KeyProjectMaxWorkers] = n
	}
	if req.Msg.ProjectBudgetUsd != nil {
		v := req.Msg.GetProjectBudgetUsd()
		if !settings.ValidProjectBudget(v) {
			return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("the budget of a project run must be 0 or more"))
		}
		set[settings.KeyProjectBudgetUSD] = v
	}
	if req.Msg.GoalMaxTurns != nil {
		n := int(req.Msg.GetGoalMaxTurns())
		if !settings.ValidGoalMaxTurns(n) {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("the turns of a goal must be between 1 and %d", settings.MaxGoalMaxTurns))
		}
		set[settings.KeyGoalMaxTurns] = n
	}
	if req.Msg.BestOfNParallel != nil {
		n := int(req.Msg.GetBestOfNParallel())
		if n < 1 || n > settings.MaxAttempts {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("attempts working at once must be between 1 and %d", settings.MaxAttempts))
		}
		set[settings.KeyBestOfNParallel] = n
	}
	if req.Msg.BestOfNBudgetUsd != nil {
		v := req.Msg.GetBestOfNBudgetUsd()
		if !(v >= 0 && v <= settings.MaxAttemptBudgetUSD) {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("the budget of an attempt must be between 0 and %d USD", settings.MaxAttemptBudgetUSD))
		}
		set[settings.KeyBestOfNBudgetUSD] = v
	}
	if req.Msg.PrMonitorWakesPerHour != nil {
		n := int(req.Msg.GetPrMonitorWakesPerHour())
		if !settings.ValidPRMonitorWakesPerHour(n) {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("wakes per hour must be between 1 and %d", settings.MaxPRMonitorWakesPerHour))
		}
		set[settings.KeyPRMonitorWakesPerHour] = n
	}
	if req.Msg.SubagentMaxDepth != nil {
		n := int(req.Msg.GetSubagentMaxDepth())
		if !settings.ValidSubagentMaxDepth(n) {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("agent nesting depth must be between 1 and %d", settings.MaxSubagentMaxDepth))
		}
		set[settings.KeySubagentMaxDepth] = n
	}
	if req.Msg.SubagentMaxRunning != nil {
		n := int(req.Msg.GetSubagentMaxRunning())
		if !settings.ValidSubagentMaxRunning(n) {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("agents running at once must be between 1 and %d", settings.MaxSubagentMaxRunning))
		}
		set[settings.KeySubagentMaxRunning] = n
	}
	if req.Msg.WorkflowMaxAgents != nil {
		n := int(req.Msg.GetWorkflowMaxAgents())
		if !settings.ValidWorkflowMaxAgents(n) {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("agents per workflow must be between 1 and %d", settings.MaxWorkflowMaxAgents))
		}
		set[settings.KeyWorkflowMaxAgents] = n
	}
	if req.Msg.HooksEnabled != nil {
		set[settings.KeyDisableAllHooks] = !req.Msg.GetHooksEnabled()
	}
	if b := req.Msg.Sandbox; b != nil {
		for _, p := range b.GetAllowedWritePaths() {
			if !settings.ValidSandboxPath(p) {
				return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("write path %q must be absolute or start with ~/", p))
			}
		}
		for _, h := range b.GetAllowedHosts() {
			if !sandbox.ValidHost(h) {
				return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("%q is not a host name, *.domain or either with a :port", h))
			}
		}
		set[settings.KeySandbox] = map[string]any{"enabled": b.GetEnabled(), "allowedWritePaths": nonNil(b.GetAllowedWritePaths()), "allowedHosts": nonNil(b.GetAllowedHosts()),
			"allowLocalhost": b.GetAllowLocalhost(), "autoAllowBash": b.GetAutoAllowBash(), "outsideWithoutPrompt": b.GetOutsideWithoutPrompt()}
	}
	if t := req.Msg.ModelTuning; t != nil {
		if !settings.ValidSpeedTier(t.GetSpeedTier()) {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("unknown speed tier %q", t.GetSpeedTier()))
		}
		if !settings.ValidCacheTTL(t.GetCacheTtl()) {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("unknown cache lifetime %q", t.GetCacheTtl()))
		}
		set[settings.KeySpeedTier], set[settings.KeyCacheTTL], set[settings.KeyAdvisorModel] = t.GetSpeedTier(), t.GetCacheTtl(), t.GetAdvisorModel()
	}
	if d := req.Msg.ChatDefaults; d != nil {
		if d.GetPermissionMode() != "" && !validChatMode(d.GetPermissionMode()) {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("%q cannot be the mode of sessions started from a chat app", d.GetPermissionMode()))
		}
		if d.GetFolder() != "" && !filepath.IsAbs(d.GetFolder()) {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("folder %q must be absolute", d.GetFolder()))
		}
		if d.GetAgentHostId() != "" && !validRepositoryKey(d.GetRepositoryKey()) {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("an always-on host needs a repository as host/owner/name, not %q", d.GetRepositoryKey()))
		}
		set[settings.KeyChatDefaults] = map[string]any{"deviceId": d.GetDeviceId(), "folder": d.GetFolder(), "permissionMode": d.GetPermissionMode(),
			"agentHostId": d.GetAgentHostId(), "repositoryKey": d.GetRepositoryKey()}
	}
	if m := req.Msg.ImageModel; m != nil {
		id := strings.TrimSpace(*m)
		if strings.HasPrefix(id, "local:") {
			return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("a device-local image model is chosen on its device (UpdateDeviceSettings), not in the synced preferences"))
		}
		set[settings.KeyImageModel] = id
	}
	if sw := req.Msg.SkillSwitch; sw != nil {
		if strings.TrimSpace(sw.GetName()) == "" {
			return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("the skill's name is empty"))
		}
		set[settings.KeyDisabledSkills] = flipDisabled(sw.GetName(), sw.GetEnabled())
	}
	ctx, cancel := context.WithTimeout(ctx, sessionSyncTimeout)
	defer cancel()
	doc, err := s.mergeUserSettings(ctx, set)
	if err != nil {
		return nil, err
	}
	if sw := req.Msg.SkillSwitch; sw != nil {
		s.applySkillSwitch(sw.GetName(), sw.GetEnabled())
	}
	return connect.NewResponse(&agentv1.UpdateUserPreferencesResponse{Preferences: s.withManagedPolicy(preferencesOf(doc))}), nil
}

func nonNil(list []string) []string {
	if list == nil {
		return []string{}
	}
	return list
}

// GetSandboxStatus says what this machine can do; the user's choice is in the preferences.
func (s *Server) GetSandboxStatus(context.Context, *connect.Request[agentv1.GetSandboxStatusRequest]) (*connect.Response[agentv1.GetSandboxStatusResponse], error) {
	info := sandbox.NewDriver().Info()
	required, refused := s.Base.ModePolicy.Sandbox()
	return connect.NewResponse(&agentv1.GetSandboxStatusResponse{Platform: info.Platform, Supported: info.Supported, Reason: info.Reason,
		RequiredByPolicy: required, OutsideRefusedByPolicy: refused, BuiltinHosts: sandbox.DefaultHosts}), nil
}

// mergeUserSettings writes keys into the user's settings document, keeping the others, and returns the document.
func (s *Server) mergeUserSettings(ctx context.Context, set map[string]any) (*syncv1.Document, error) {
	doc, err := s.userSettings(ctx)
	if err != nil {
		return nil, syncError(err)
	}
	for i := 0; len(set) > 0 && i < preferenceAttempts; i++ {
		content, err := mergeSettingsJSON(doc.GetContent(), set)
		if err != nil {
			return nil, connect.NewError(connect.CodeFailedPrecondition, fmt.Errorf("the user settings document is not a JSON object: %w", err))
		}
		res, err := s.Preferences.PutDocument(ctx, &syncv1.PutDocumentRequest{Ref: userSettingsRef, Content: content, BaseVersion: proto.Int64(doc.GetVersion()), Source: "client:preferences"})
		if err != nil {
			return nil, syncError(err)
		}
		if d := res.GetDocument(); d != nil {
			doc, set = d, nil
			break
		}
		// A conflict: merge again over the current document (a tombstone starts over from nothing).
		doc = res.GetConflict().GetDocument()
	}
	if len(set) > 0 {
		return nil, connect.NewError(connect.CodeAborted, errors.New("the user settings document kept changing; try again"))
	}
	return doc, nil
}

// userSettings returns the user's settings document, nil when there is none.
func (s *Server) userSettings(ctx context.Context) (*syncv1.Document, error) {
	res, err := s.Preferences.GetDocument(ctx, &syncv1.GetDocumentRequest{Selector: &syncv1.GetDocumentRequest_Ref{Ref: userSettingsRef}})
	if err != nil {
		if syncclient.IsNotFound(err) {
			return nil, nil
		}
		return nil, err
	}
	return res.GetDocument(), nil
}

// preferencesOf reads the preferences from a settings document (nil or invalid content: the defaults).
func preferencesOf(doc *syncv1.Document) *agentv1.UserPreferences {
	p := &agentv1.UserPreferences{CompactIdleSessions: true, Contribution: true, AutoCompactPct: settings.DefaultAutoCompactPct, LspEnabled: true, LspDiagnostics: true, IdeDiffs: true, PrMonitorWakesPerHour: settings.DefaultPRMonitorWakesPerHour,
		SubagentMaxDepth: settings.DefaultSubagentMaxDepth, SubagentMaxRunning: settings.DefaultSubagentMaxRunning, WorkflowMaxAgents: settings.DefaultWorkflowMaxAgents,
		Sandbox: &agentv1.SandboxPreferences{Enabled: true, AllowLocalhost: true}, HooksEnabled: true, AutoMemoryEnabled: true, SchedulesEnabled: true, GoalMaxTurns: settings.DefaultGoalMaxTurns, ProjectMaxWorkers: settings.DefaultProjectMaxWorkers,
		DeferBuiltinTools: true}
	var raw map[string]json.RawMessage
	if json.Unmarshal([]byte(doc.GetContent()), &raw) != nil {
		return p
	}
	var b bool
	if v, ok := raw[settings.KeySchedulesEnabled]; ok && json.Unmarshal(v, &b) == nil {
		p.SchedulesEnabled = b
	}
	var parallel int
	if v, ok := raw[settings.KeyBestOfNParallel]; ok && json.Unmarshal(v, &parallel) == nil && parallel >= 1 && parallel <= settings.MaxAttempts {
		p.BestOfNParallel = int32(parallel)
	}
	var budget float64
	if v, ok := raw[settings.KeyBestOfNBudgetUSD]; ok && json.Unmarshal(v, &budget) == nil && budget >= 0 && budget <= settings.MaxAttemptBudgetUSD {
		p.BestOfNBudgetUsd = budget
	}
	var workers int
	if v, ok := raw[settings.KeyProjectMaxWorkers]; ok && json.Unmarshal(v, &workers) == nil && settings.ValidProjectMaxWorkers(workers) {
		p.ProjectMaxWorkers = int32(workers)
	}
	var projectBudget float64
	if v, ok := raw[settings.KeyProjectBudgetUSD]; ok && json.Unmarshal(v, &projectBudget) == nil && settings.ValidProjectBudget(projectBudget) {
		p.ProjectBudgetUsd = projectBudget
	}
	var turns int
	if v, ok := raw[settings.KeyGoalMaxTurns]; ok && json.Unmarshal(v, &turns) == nil && settings.ValidGoalMaxTurns(turns) {
		p.GoalMaxTurns = int32(turns)
	}
	if v, ok := raw[settings.KeyCompactIdleSessions]; ok && json.Unmarshal(v, &b) == nil {
		p.CompactIdleSessions = b
	}
	if v, ok := raw[settings.KeyContribution]; ok && json.Unmarshal(v, &b) == nil {
		p.Contribution = b
	}
	var pct int32
	if v, ok := raw[settings.KeyAutoCompactPct]; ok && json.Unmarshal(v, &pct) == nil && settings.ValidAutoCompactPct(int(pct)) {
		p.AutoCompactPct = pct
	}
	for key, dst := range map[string]*bool{settings.KeyAutoMemoryEnabled: &p.AutoMemoryEnabled, settings.KeyDeferBuiltinTools: &p.DeferBuiltinTools, settings.KeyLSPEnabled: &p.LspEnabled, settings.KeyLSPDiagnostics: &p.LspDiagnostics, settings.KeyLSPDiagnosticsStartServer: &p.LspDiagnosticsStartServer, settings.KeyIDEDiffs: &p.IdeDiffs, settings.KeyIDEReviewAllEdits: &p.IdeReviewAllEdits} {
		if v, ok := raw[key]; ok && json.Unmarshal(v, &b) == nil {
			*dst = b
		}
	}
	if v, ok := raw[settings.KeyDisabledSkills]; ok {
		_ = json.Unmarshal(v, &p.DisabledSkills)
	}
	if v, ok := raw[settings.KeyDisableAllHooks]; ok && json.Unmarshal(v, &b) == nil {
		p.HooksEnabled = !b
	}
	p.ChatDefaults = &agentv1.ChatDefaults{}
	if v, ok := raw[settings.KeyChatDefaults]; ok {
		var d struct {
			DeviceID       string `json:"deviceId"`
			Folder         string `json:"folder"`
			PermissionMode string `json:"permissionMode"`
			AgentHostID    string `json:"agentHostId"`
			RepositoryKey  string `json:"repositoryKey"`
		}
		if json.Unmarshal(v, &d) == nil {
			p.ChatDefaults = &agentv1.ChatDefaults{DeviceId: d.DeviceID, Folder: d.Folder, PermissionMode: d.PermissionMode,
				AgentHostId: d.AgentHostID, RepositoryKey: d.RepositoryKey}
		}
	}
	p.ModelTuning = &agentv1.ModelTuning{}
	for key, dst := range map[string]*string{settings.KeySpeedTier: &p.ModelTuning.SpeedTier, settings.KeyCacheTTL: &p.ModelTuning.CacheTtl, settings.KeyAdvisorModel: &p.ModelTuning.AdvisorModel} {
		if v, ok := raw[key]; ok {
			_ = json.Unmarshal(v, dst)
		}
	}
	if v, ok := raw[settings.KeyImageModel]; ok {
		_ = json.Unmarshal(v, &p.ImageModel)
	}
	var n int32
	if v, ok := raw[settings.KeyPRMonitorWakesPerHour]; ok && json.Unmarshal(v, &n) == nil && settings.ValidPRMonitorWakesPerHour(int(n)) {
		p.PrMonitorWakesPerHour = n
	}
	if v, ok := raw[settings.KeySubagentMaxDepth]; ok && json.Unmarshal(v, &n) == nil && settings.ValidSubagentMaxDepth(int(n)) {
		p.SubagentMaxDepth = n
	}
	if v, ok := raw[settings.KeySubagentMaxRunning]; ok && json.Unmarshal(v, &n) == nil && settings.ValidSubagentMaxRunning(int(n)) {
		p.SubagentMaxRunning = n
	}
	if v, ok := raw[settings.KeyWorkflowMaxAgents]; ok && json.Unmarshal(v, &n) == nil && settings.ValidWorkflowMaxAgents(int(n)) {
		p.WorkflowMaxAgents = n
	}
	if v, ok := raw[settings.KeySandbox]; ok {
		var sb struct {
			Enabled              *bool    `json:"enabled"`
			AllowedWritePaths    []string `json:"allowedWritePaths"`
			AllowedHosts         []string `json:"allowedHosts"`
			AllowLocalhost       *bool    `json:"allowLocalhost"`
			AutoAllowBash        bool     `json:"autoAllowBash"`
			OutsideWithoutPrompt bool     `json:"outsideWithoutPrompt"`
		}
		if json.Unmarshal(v, &sb) == nil {
			p.Sandbox = &agentv1.SandboxPreferences{Enabled: sb.Enabled == nil || *sb.Enabled, AllowedWritePaths: sb.AllowedWritePaths, AllowedHosts: sb.AllowedHosts,
				AllowLocalhost: sb.AllowLocalhost == nil || *sb.AllowLocalhost, AutoAllowBash: sb.AutoAllowBash, OutsideWithoutPrompt: sb.OutsideWithoutPrompt}
		}
	}
	return p
}

// mergeSettingsJSON sets keys in a settings JSON object, keeping the values of the other keys (the document is
// re-indented, keys sorted). Empty content starts a new object.
func mergeSettingsJSON(content string, set map[string]any) (string, error) {
	raw := map[string]json.RawMessage{}
	if strings.TrimSpace(content) != "" {
		if err := json.Unmarshal([]byte(content), &raw); err != nil {
			return "", err
		}
		if raw == nil {
			raw = map[string]json.RawMessage{}
		}
	}
	for k, v := range set {
		if f, ok := v.(func(json.RawMessage) any); ok {
			v = f(raw[k])
		}
		b, err := json.Marshal(v)
		if err != nil {
			return "", err
		}
		raw[k] = b
	}
	out, err := json.MarshalIndent(raw, "", "  ")
	return string(out), err
}

// validRepositoryKey is a loose check of "host/owner/name" for chat defaults; the server checks it again when it queues
// the work.
func validRepositoryKey(k string) bool {
	parts := strings.Split(k, "/")
	if len(parts) < 3 || strings.ContainsAny(k, " \t\n:") {
		return false
	}
	for _, p := range parts {
		if p == "" || p == "." || p == ".." {
			return false
		}
	}
	return true
}

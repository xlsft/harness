// Package tools implements the local tools executed by the agent loop. Tool
// names and parameters match Claude Code; descriptions and JSON schemas come
// from the prompt bundle, execution semantics live here.
package tools

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/xlsft/harness/packages/client/llm"
	"github.com/xlsft/harness/packages/client/sandbox"
)

// Result is the outcome of a tool call.
type Result struct {
	// Content is the tool_result content sent to the model.
	Content []llm.ContentBlock
	IsError bool
	// Structured is persisted as toolUseResult in the session transcript.
	Structured any
	// Summary is a short human-readable outcome ("Read 42 lines").
	Summary string
}

// TextResult builds a successful text result.
func TextResult(s string, structured any) Result {
	return Result{Content: []llm.ContentBlock{llm.TextBlock(s)}, Structured: structured}
}

// ErrorResult builds an error result in the <tool_use_error> convention.
func ErrorResult(format string, args ...any) Result {
	msg := fmt.Sprintf(format, args...)
	return Result{Content: []llm.ContentBlock{llm.TextBlock("<tool_use_error>" + msg + "</tool_use_error>")}, IsError: true, Structured: "Error: " + msg}
}

// Tool is one executable tool.
type Tool interface {
	Name() string
	// ReadOnly reports whether this call has no side effects; read-only calls
	// may run in parallel and are permitted in plan mode.
	ReadOnly(input json.RawMessage) bool
	// Run executes the call. Implementations must honor ctx cancellation.
	Run(ctx context.Context, env *Env, call Call) Result
}

// AlwaysAsker is implemented by tools whose every call needs an explicit
// user confirmation, whatever the permission rules and mode say (MCP servers
// with requires_user_interaction).
type AlwaysAsker interface {
	AlwaysAsk() bool
}

// ModelHider is implemented by tools that are offered to the model only while something holds (computer use: a
// device-local switch and what the platform's driver can do). The tool stays registered, and its Run must refuse by itself.
type ModelHider interface {
	HiddenFromModel() bool
}

// PermissionHints are facts about a call that the permission check needs and only the tool can tell: the page a
// browser action acts on, or why its target is a sensitive field.
type PermissionHints struct {
	// URL is the page the call acts on or loads ("" when there is none).
	URL string
	// FilePaths asks the agent to run the permission check for every path before the call starts (MultiRead).
	FilePaths []string
	// Sensitive, when set, says why only the user may approve the call (typing into a password field...).
	Sensitive string
	// CheckAs, when set, is the tool whose check applies, because that is what the call amounts to: "Bash" for
	// running Command in Cwd (classification, rules, auto mode and the prompt all see that command line), or
	// "BrowserNavigate" for opening URL. Rules naming the tool itself do not apply then.
	CheckAs string
	Command string
	Cwd     string
	// NoEffect says the call can only report an error: it needs no approval.
	NoEffect bool
	// ReadOnly makes the check treat this call as read-only, whatever the tool's own classification says (the tool
	// knows from its input and the session's state that it is harmless). With Sensitive set, the user is asked even
	// in plan mode rather than the call being refused there.
	ReadOnly bool
	// Label, when set, is what the permission prompt calls the call instead of its tool name (rules never see it).
	Label string
	// OutsideSandbox: the call asks to run Command outside the OS sandbox (OutsideSandboxParam).
	OutsideSandbox bool
}

// PermissionHinter is implemented by tools whose permission check depends on state outside the input (the
// browser tools). The agent loop calls it right before the check.
type PermissionHinter interface {
	PermissionHints(ctx context.Context, env *Env, call Call) PermissionHints
}

// Call identifies one tool invocation.
type Call struct {
	ID    string
	Input json.RawMessage
}

// EditWatcher hears about the files the file tools write (language servers, package lsp).
type EditWatcher interface {
	// FileEdited runs after a tool wrote path, before the tool answers. It may wait, for a small bounded time, so that
	// what it finds reaches the model's next request.
	FileEdited(ctx context.Context, env *Env, path string)
	// PendingDiagnostics returns the errors to tell the agent (Env.AgentID) about now, "" when there are none.
	PendingDiagnostics(agentID string) string
}

// Env is the execution environment shared by tools within a session.
type Env struct {
	// Cwd is the primary working directory (project root).
	Cwd string
	// AdditionalDirs are extra directories the shell may cd into.
	AdditionalDirs []string
	// ScratchDir holds per-session temporary files (large outputs, shell state).
	ScratchDir string
	// SessionID identifies the session.
	SessionID string
	// PlansDir receives plans written by ExitPlanMode.
	PlansDir string
	// Files tracks read state for read-before-write checks.
	Files *FileState
	// Shell keeps the persistent Bash cwd.
	Shell *Shell
	// Tasks runs background shell commands (nil disables backgrounding).
	Tasks *TaskManager
	// Reminders gives access to bundle reminder templates (may be nil).
	Reminders func(key string) string
	// RipgrepPath overrides ripgrep lookup; "-" disables ripgrep.
	RipgrepPath string
	// BeforeEdit is called before a file tool modifies path (checkpoints).
	BeforeEdit func(path string)
	// BeforeEditChecked does the same and reports whether the snapshot exists: the document tools refuse to write
	// without one. Nil falls back to BeforeEdit.
	BeforeEditChecked func(path string) error
	// Edits hears about files after the file tools wrote them (nil: nobody does).
	Edits EditWatcher
	// Editor is the extension of the editor the session runs under, when the integration is on (nil otherwise).
	Editor EditorOpener
	// Skills runs the skills of the Skill tool (nil: none).
	Skills SkillRunner
	// Agents is the session's set of subagents (nil disables the agent tools); AgentID is the subagent this Env
	// belongs to (empty for the session's main agent).
	Agents  Agents
	AgentID string
	// Workflows is the session's set of runs of the Workflow tool (set for the main agent only; nil disables the tool).
	Workflows Workflows
	// TaskGraph is the session's task graph, shared by all its agents (nil disables its tools).
	TaskGraph *TaskGraph
	// ReadDenied reports whether a permission rule denies reading path (nil: none does).
	ReadDenied func(path string) bool
	// Objects is the object store (nil without a server).
	Objects ObjectStore
	// Library is the server's artifacts, Knowledge and issues (nil without a server).
	Library LibraryAPI
	// Trackers is this device's side of trackers: Knowledge's merged view and issues on its connections (nil: the server only).
	Trackers DeviceTrackers
	// ProjectOfFolder is the project a folder is linked to on this device (nil: none).
	ProjectOfFolder func(folder string) string
	// Sandbox confines the commands the model runs (nil: nothing does).
	Sandbox *sandbox.Session
	// WorktreeSetup runs the setup of a worktree the session just created (nil: none runs).
	WorktreeSetup WorktreeSetupFunc

	push     pushThrottle
	findings findingsState

	mu        sync.Mutex
	host      Host
	mover     Mover
	envFilter func([]string) []string
	memoryMB  int
	// extraEnv is added to the environment of spawned processes (mu).
	extraEnv []string
}

// SetAdditionalDirs replaces the additional directories while the session runs (the environment of its
// folder changed); tool calls that start afterwards see them.
func (e *Env) SetAdditionalDirs(dirs []string) {
	e.mu.Lock()
	e.AdditionalDirs = append([]string(nil), dirs...)
	e.mu.Unlock()
}

// SetShellLimits sets what the model's commands run under from the next command on: a filter over their environment (nil
// leaves it as it is) and a cap on their memory in MB (0: none; Linux only).
func (e *Env) SetShellLimits(filter func([]string) []string, memoryMB int) {
	e.mu.Lock()
	e.envFilter, e.memoryMB = filter, memoryMB
	e.mu.Unlock()
}

// ShellLimits returns what SetShellLimits set.
func (e *Env) ShellLimits() (filter func([]string) []string, memoryMB int) {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.envFilter, e.memoryMB
}

// SetExtraEnv replaces the NAME=value entries added to the environment of the processes tools spawn (shell
// commands and background tasks), from the next command on.
func (e *Env) SetExtraEnv(env []string) {
	e.mu.Lock()
	e.extraEnv = append([]string(nil), env...)
	e.mu.Unlock()
}

// ExtraEnv returns the entries set with SetExtraEnv.
func (e *Env) ExtraEnv() []string {
	e.mu.Lock()
	defer e.mu.Unlock()
	return append([]string(nil), e.extraEnv...)
}

// NewEnv creates an Env with fresh state.
func NewEnv(cwd, scratch string) *Env {
	e := &Env{Cwd: cwd, ScratchDir: scratch, Files: NewFileState()}
	e.Shell = NewShell(e)
	return e
}

// SetHost installs the session host (the agent).
func (e *Env) SetHost(h Host) {
	e.mu.Lock()
	e.host = h
	e.mu.Unlock()
}

// Host returns the session host or nil.
func (e *Env) Host() Host {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.host
}

// SetMover installs the session side of the tools that move the session (places.go).
func (e *Env) SetMover(m Mover) {
	e.mu.Lock()
	e.mover = m
	e.mu.Unlock()
}

// Mover returns the session's Mover, or nil where the session cannot move.
func (e *Env) Mover() Mover {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.mover
}

// CurrentDir returns the primary working directory. Cwd changes while a session runs (Relocate), so tools read it
// here.
func (e *Env) CurrentDir() string {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.Cwd
}

// Relocate makes cwd the primary working directory, from the next tool call on, and moves the shell there.
func (e *Env) Relocate(cwd string, additional []string) {
	e.mu.Lock()
	e.Cwd = cwd
	e.AdditionalDirs = append([]string(nil), additional...)
	sh := e.Shell
	e.mu.Unlock()
	if sh != nil {
		sh.relocate(cwd)
	}
}

// WorkingDirs returns Cwd plus AdditionalDirs.
func (e *Env) WorkingDirs() []string {
	e.mu.Lock()
	defer e.mu.Unlock()
	return append([]string{e.Cwd}, e.AdditionalDirs...)
}

func (e *Env) reminder(key string) string {
	if e.Reminders == nil {
		return ""
	}
	return e.Reminders(key)
}

func (e *Env) beforeEdit(path string) {
	if e.BeforeEdit != nil {
		e.BeforeEdit(path)
	}
}

func (e *Env) beforeEditChecked(path string) error {
	if e.BeforeEditChecked != nil {
		return e.BeforeEditChecked(path)
	}
	e.beforeEdit(path)
	return nil
}

func (e *Env) afterEdit(ctx context.Context, path string) {
	if e.Edits != nil {
		e.Edits.FileEdited(ctx, e, path)
	}
}

// EditorOpener opens files in the editor the session runs under.
type EditorOpener interface {
	// OpenInEditor opens path at line (0: wherever it was). attached is false when no editor answers for this session;
	// name is what it calls itself.
	OpenInEditor(ctx context.Context, path string, line int) (name string, attached bool, err error)
}

// Host is the session side of tools that change session state: permission
// mode, reminders for the next model request, the todo list and user
// interaction. The agent implements it.
type Host interface {
	PermissionMode() string
	SetPermissionMode(mode string) error
	// Remind queues a bundle reminder for the next model request.
	Remind(id string, vars map[string]string)
	Todos() []Todo
	SetTodos(todos []Todo)
	// Interactor returns the interactive frontend, or nil in non-interactive mode.
	Interactor() Interactor
}

// ErrNonInteractive is returned by an Interactor that cannot ask the user.
var ErrNonInteractive = errors.New("no interactive user is attached to this session")

// Interactor asks the user questions and plan approvals (AgentService).
type Interactor interface {
	// AskQuestions blocks until the user answers normalized questions (see
	// NormalizeQuestions), skips them or answers with a chat message. Chat
	// messages sent meanwhile do not end the wait.
	AskQuestions(ctx context.Context, toolUseID string, qs []Question) (QuestionResponse, error)
	// ProposePlan blocks until the user approves or rejects the plan.
	ProposePlan(ctx context.Context, toolUseID, plan, path string) (PlanResponse, error)
}

// PlanDecision is the user's answer to a proposed plan.
type PlanDecision int

// Plan decisions.
const (
	PlanApproveAcceptEdits PlanDecision = iota + 1
	PlanApproveManual
	PlanKeepPlanning
)

// PlanResponse is the answer to ProposePlan.
type PlanResponse struct {
	Decision PlanDecision
	Feedback string
}

// Registry holds tools by name.
type Registry struct {
	// MCP servers add and remove tools while a turn runs.
	mu    sync.RWMutex
	order []string
	tools map[string]Tool
}

// NewRegistry registers the given tools.
func NewRegistry(ts ...Tool) *Registry {
	r := &Registry{tools: map[string]Tool{}}
	for _, t := range ts {
		r.Register(t)
	}
	return r
}

// Default returns the built-in tool set. Only tools the prompt bundle
// defines are exposed to the model.
func Default() *Registry {
	return NewRegistry(&Bash{}, &PowerShell{}, &Glob{}, &Grep{}, &Read{}, &MultiRead{}, &Edit{}, &Write{},
		&AskUserQuestion{}, &EnterPlanMode{}, &ExitPlanMode{}, &TodoWrite{}, &WrapUp{}, &TaskStop{}, &TaskOutput{}, &Wait{}, &Show{}, &Visual{}, &EnterWorktree{}, &ExitWorktree{}, &ChangeDirectory{}, &RequestDirectory{}, &ProposeBranch{}, &SyncWithBase{}, &Agent{}, &SendMessage{}, &ListAgents{}, &Workflow{}, &Monitor{}, &NotebookEdit{}, &NotebookRun{}, &DocumentRead{}, &DocumentEdit{}, &PushNotification{}, &ReadNotifications{}, &SendUserFile{}, &ReportFindings{}, &Skill{}, &SettingsGet{}, &SettingsSet{}, &OpenInEditor{}, &RevealPath{}, &KeepAwake{}, &SessionSetModel{}, &SessionSetEffort{}, &SessionSetMode{}, &SessionSetTitle{}, &MultiEdit{}, &LS{}, &TaskInput{})
}

// Register adds or replaces a tool.
func (r *Registry) Register(t Tool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.tools[t.Name()]; !ok {
		r.order = append(r.order, t.Name())
	}
	r.tools[t.Name()] = t
}

// Remove drops a tool.
func (r *Registry) Remove(name string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.tools, name)
	for i, n := range r.order {
		if n == name {
			r.order = append(r.order[:i], r.order[i+1:]...)
			break
		}
	}
}

// Get returns a tool by name.
func (r *Registry) Get(name string) (Tool, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	t, ok := r.tools[name]
	return t, ok
}

// Names returns tool names in registration order.
func (r *Registry) Names() []string {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return append([]string(nil), r.order...)
}

// FileState records which files were read, their modification time and
// content, for the read-before-write, modified-since-read and file_changed
// checks.
type FileState struct {
	mu    sync.Mutex
	files map[string]*fileRecord
}

// maxTrackedContent is the largest file whose content is kept for diffs.
const maxTrackedContent = 256 * 1024

type fileRecord struct {
	mtime   time.Time
	size    int64
	hash    [32]byte
	content string
	hasText bool
}

// NewFileState returns an empty tracker.
func NewFileState() *FileState { return &FileState{files: map[string]*fileRecord{}} }

// MarkRead records the current state of path (reading it from disk).
func (f *FileState) MarkRead(path string) {
	data, err := os.ReadFile(path)
	if err != nil {
		return
	}
	f.MarkReadContent(path, data)
}

// MarkReadContent records path with content data already read.
func (f *FileState) MarkReadContent(path string, data []byte) {
	st, err := os.Stat(path)
	if err != nil {
		return
	}
	rec := &fileRecord{mtime: st.ModTime(), size: st.Size(), hash: sha256.Sum256(data)}
	if len(data) <= maxTrackedContent && !bytes.Contains(data[:min(len(data), 8192)], []byte{0}) {
		rec.content, rec.hasText = string(data), true
	}
	f.mu.Lock()
	f.files[filepath.Clean(path)] = rec
	f.mu.Unlock()
}

// WasRead reports whether path is tracked.
func (f *FileState) WasRead(path string) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	_, ok := f.files[filepath.Clean(path)]
	return ok
}

// Forget removes a record.
func (f *FileState) Forget(path string) {
	f.mu.Lock()
	delete(f.files, filepath.Clean(path))
	f.mu.Unlock()
}

// CheckWritable returns an error message when an existing file was not read
// or was modified after it was read.
func (f *FileState) CheckWritable(path string) string {
	st, err := os.Stat(path)
	if err != nil {
		return "" // new file
	}
	f.mu.Lock()
	rec, ok := f.files[filepath.Clean(path)]
	f.mu.Unlock()
	if !ok {
		return "File has not been read yet. Read it first before writing to it."
	}
	if !st.ModTime().Equal(rec.mtime) || st.Size() != rec.size {
		return "File has been modified since read, either by the user or by a linter. Read it again before attempting to write it."
	}
	return ""
}

// FileChange describes a tracked file that changed on disk.
type FileChange struct {
	Path string
	// Diff is a short unified diff (empty when the old content is unknown).
	Diff string
}

// Changes detects tracked files modified on disk since a tool last read or
// wrote them, updates their records (the reminder counts as a read) and
// returns short diffs. Deleted files are forgotten.
func (f *FileState) Changes(maxDiffLines int) []FileChange {
	f.mu.Lock()
	paths := make([]string, 0, len(f.files))
	for p := range f.files {
		paths = append(paths, p)
	}
	f.mu.Unlock()
	sort.Strings(paths)
	var out []FileChange
	for _, p := range paths {
		f.mu.Lock()
		rec := f.files[p]
		f.mu.Unlock()
		if rec == nil {
			continue
		}
		st, err := os.Stat(p)
		if err != nil {
			f.Forget(p)
			continue
		}
		if st.ModTime().Equal(rec.mtime) && st.Size() == rec.size {
			continue
		}
		data, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		if sha256.Sum256(data) == rec.hash {
			f.mu.Lock()
			rec.mtime, rec.size = st.ModTime(), st.Size()
			f.mu.Unlock()
			continue
		}
		ch := FileChange{Path: p}
		if rec.hasText && len(data) <= maxTrackedContent {
			ch.Diff = UnifiedDiff(DiffLines(rec.content, string(data), 2), maxDiffLines)
		}
		f.MarkReadContent(p, data)
		out = append(out, ch)
	}
	return out
}

// decode unmarshals input into v and reports input errors uniformly.
func decode(input json.RawMessage, v any) error {
	if len(input) == 0 {
		input = json.RawMessage("{}")
	}
	var probe map[string]json.RawMessage
	if err := json.Unmarshal(input, &probe); err != nil {
		return fmt.Errorf("InputValidationError: input must be a JSON object: %v", err)
	}
	if bad, ok := probe["__invalid_json__"]; ok {
		return fmt.Errorf("InputValidationError: tool input is not valid JSON: %s", bad)
	}
	if err := json.Unmarshal(input, v); err != nil {
		return fmt.Errorf("InputValidationError: %v", err)
	}
	return nil
}

// resolvePath makes p absolute relative to base.
func resolvePath(base, p string) string {
	if p == "" {
		return base
	}
	if strings.HasPrefix(p, "~/") {
		if h, err := os.UserHomeDir(); err == nil {
			p = filepath.Join(h, p[2:])
		}
	}
	if !filepath.IsAbs(p) {
		p = filepath.Join(base, p)
	}
	return filepath.Clean(p)
}

// within reports whether path is inside one of dirs.
func within(path string, dirs []string) bool {
	path = evalPath(path)
	for _, d := range dirs {
		d = evalPath(d)
		rel, err := filepath.Rel(d, path)
		if err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			return true
		}
	}
	return false
}

func evalPath(p string) string {
	if r, err := filepath.EvalSymlinks(p); err == nil {
		return r
	}
	return filepath.Clean(p)
}

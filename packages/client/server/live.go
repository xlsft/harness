package server

import (
	"context"
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/xlsft/harness/packages/client/agent"
	"github.com/xlsft/harness/packages/client/bootstrap"
	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	"github.com/xlsft/harness/packages/client/hooks"
	"github.com/xlsft/harness/packages/client/llm"
	"github.com/xlsft/harness/packages/client/pbconv"
	"github.com/xlsft/harness/packages/client/permissions"
	transcript "github.com/xlsft/harness/packages/client/session"
	"github.com/xlsft/harness/packages/client/syncclient"
	"github.com/xlsft/harness/packages/client/tools"
	"google.golang.org/protobuf/proto"
)

type permissionAnswer struct {
	d        permissions.Decision
	decision agentv1.RespondToPermissionRequest_Decision
}

type pendingPermission struct {
	ch          chan permissionAnswer
	suggestions []string
}

type planAnswer struct {
	resp     tools.PlanResponse
	decision agentv1.RespondToPlanRequest_Decision
}

type liveSession struct {
	reactions map[int64]string
	// answeredEdits are the files whose next edit a person answered for (ide.go).
	answeredEdits map[string]bool

	srv    *Server
	sess   *bootstrap.Session
	driver *agent.Driver
	hub    *hub
	files  fileCache
	// Who looks at the session (UpdateViewerPresence).
	presence viewerPresence

	// infoMu orders SessionUpdated events: the snapshot is taken and
	// published under it, so an older snapshot never follows a newer one.
	infoMu sync.Mutex

	mu               sync.Mutex
	status           agentv1.SessionStatus
	pendingPerm      map[string]*pendingPermission
	pendingQ         map[string]*pendingQuestion
	questions        questionQueue
	questionAutoSkip bool
	pendingPlan      map[string]chan planAnswer
	// pendingAccess are the open access cards of computer use (computeruse.go).
	pendingAccess map[string]*pendingComputerAccess
	// pendingReviews are the open review cards of skills drafted from a demo recording (demo.go).
	pendingReviews map[string]*pendingSkillReview
	waiting        int
	queue          []*agentv1.UserMessage
	seen           map[string]bool
	messageID      string
	branch         string
	title          string
	titleSource    titleSource
	// titleTried is set once the AI title request started.
	titleTried bool
	diff       *agentv1.DiffStats
	// A measurement of diff runs; another was asked for meanwhile (refreshDiffStats).
	diffRunning, diffAgain bool
	// history is the number of events replayed from the transcript at open.
	history   int64
	createdAt string
	updatedAt time.Time
	closed    bool
	// env is the environment state of the session (environment.go).
	env sessionEnv
	// compacting is set while a manual or idle compaction runs (runCompaction); idleCompacted once the idle
	// compactor has handled the session, until the next turn starts (idle.go).
	compacting    atomic.Bool
	idleCompacted bool
	// shells are the user shell commands of the session (usershell.go).
	shells userShells
	// relayChoice is the remote control switch on record (nil: settings decide; ls.mu); relayMu orders
	// SetSessionRelay calls (relay.go).
	relayChoice *bool
	relayMu     sync.Mutex
	// usageLimit is the latest usage-limit state (SessionInfo.usage_limit; ls.mu).
	usageLimit *agentv1.UsageLimit
	// usage watches the provider while it is out of usage (usagelimit.go); autoContinue is SetAutoContinue (ls.mu);
	// heldOnRecord: the transcript's last list of held messages is not empty (ls.mu).
	usage        usageWatch
	autoContinue bool
	heldOnRecord bool
	// moved is where the session went when it moved to an always-on host; it is read-only here then (hostmove.go; ls.mu).
	moved *agentv1.SessionMoved
	// attempt makes the session one attempt of a best-of-N group (attempts.go; ls.mu).
	attempt *transcript.Attempt
	// links are the sessions linked to this one and the notes waiting for it (sessionlinks.go).
	links linkState
	// goal is the session's goal (goal.go; goalMu). turnSeq counts the turns started; lastResult is how the latest ended
	// (ls.mu).
	goalMu     sync.Mutex
	goal       *goalRecord
	turnSeq    atomic.Int64
	lastResult agent.TurnResult

	// drivenByRelay: the user's last message came through the relay, from another machine (controltools.go).
	drivenByRelay atomic.Bool

	// ctx ends when the session closes; bg tracks its background work
	// (title, diff stats), which close waits for.
	ctx    context.Context
	cancel context.CancelFunc
	bg     sync.WaitGroup

	// setups are the worktree setups waiting for the user (worktreesetup.go).
	setups worktreeSetups
}

var (
	_ tools.Interactor     = (*liveSession)(nil)
	_ tools.Shower         = (*liveSession)(nil)
	_ tools.SessionControl = (*liveSession)(nil)
	_ tools.DeviceOwner    = (*liveSession)(nil)
)

func newLiveSession(s *Server) *liveSession {
	ctx, cancel := context.WithCancel(s.ctx)
	return &liveSession{createdAt: time.Now().UTC().Format(time.RFC3339Nano), srv: s, hub: newHub(), seen: map[string]bool{}, status: agentv1.SessionStatus_SESSION_STATUS_IDLE,
		pendingPerm: map[string]*pendingPermission{}, pendingQ: map[string]*pendingQuestion{}, pendingPlan: map[string]chan planAnswer{},
		ctx: ctx, cancel: cancel}
}

func (ls *liveSession) info() *agentv1.SessionInfo {
	ls.mu.Lock()
	defer ls.mu.Unlock()
	updated := ls.updatedAt
	if updated.IsZero() {
		updated = time.Now()
	}
	info := &agentv1.SessionInfo{
		Id: ls.sess.ID, Cwd: ls.sess.Dir(), Model: ls.sess.Agent.Model(), GitBranch: ls.branch, Title: ls.title,
		PermissionMode: modeToProto(ls.sess.Permissions.Mode()), Status: ls.statusLocked(),
		CreatedAt: ls.createdAt, UpdatedAt: updated.UTC().Format(time.RFC3339), ParentSessionId: ls.sess.ParentSessionID,
		OutputStyle: ls.sess.ActiveOutputStyle(), Worktree: worktreeToProto(ls.sess.CurrentWorktree()), DiffStats: ls.diff,
		NoFolder:   isNoFolder(ls.sess.ID, ls.sess.Dir()),
		UsageLimit: ls.usageLimit, AutoContinue: ls.autoContinue, PullRequest: ls.sess.PR.Info(),
		Effort: ls.sess.Agent.Effort(), KeepAwake: ls.srv.keepAwake().Wanted(ls.sess.ID), Moved: ls.moved, Attempt: attemptProto(ls.attempt),
	}
	ls.relayStateLocked(info)
	ls.srv.applyState(info)
	return info
}

// statusLocked is the session status (ls.mu held). A busy status without a
// running turn is never reported: whatever left it behind, nothing runs.
func (ls *liveSession) statusLocked() agentv1.SessionStatus {
	if ls.waiting > 0 {
		// A subagent can wait for the user while the main agent is idle.
		return agentv1.SessionStatus_SESSION_STATUS_NEEDS_INPUT
	}
	st := ls.status
	busy := st == agentv1.SessionStatus_SESSION_STATUS_WORKING || st == agentv1.SessionStatus_SESSION_STATUS_NEEDS_INPUT
	if busy && ls.driver != nil && !ls.driver.Busy() {
		return agentv1.SessionStatus_SESSION_STATUS_IDLE
	}
	return st
}

// publishInfo publishes SessionUpdated with the session as it is now.
func (ls *liveSession) publishInfo() {
	ls.infoMu.Lock()
	defer ls.infoMu.Unlock()
	ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_SessionUpdated{SessionUpdated: ls.info()}})
}

// settleIdle is called when no turn runs although a frontend thinks one
// does (Interrupt with nothing to interrupt): a stale busy status is
// cleared and SessionUpdated is published either way, so the frontend
// catches up.
func (ls *liveSession) settleIdle() {
	ls.mu.Lock()
	if ls.statusLocked() == agentv1.SessionStatus_SESSION_STATUS_IDLE {
		ls.status = agentv1.SessionStatus_SESSION_STATUS_IDLE
		ls.srv.keepAwake().SetBusy(ls.sess.ID, false)
	}
	ls.mu.Unlock()
	ls.publishInfo()
}

func (ls *liveSession) publish(ev *agentv1.SessionEvent) {
	ls.mu.Lock()
	ls.updatedAt = time.Now()
	ls.mu.Unlock()
	ls.hub.publish(ev)
	ls.srv.inboxObserve(ls, ev)
}

func (ls *liveSession) notice(level agentv1.Notice_Level, kind, text string) {
	ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_Notice{Notice: &agentv1.Notice{Level: level, Kind: kind, Text: text}}})
}

func (ls *liveSession) setStatus(st agentv1.SessionStatus) {
	ls.mu.Lock()
	changed := ls.status != st
	ls.status = st
	ls.mu.Unlock()
	ls.srv.keepAwake().SetBusy(ls.sess.ID, statusBusy(st))
	if changed {
		ls.publishInfo()
	}
}

// beginWait / endWait track pending user input (permission, question, plan).
func (ls *liveSession) beginWait() {
	ls.mu.Lock()
	ls.waiting++
	ls.mu.Unlock()
	ls.setStatus(agentv1.SessionStatus_SESSION_STATUS_NEEDS_INPUT)
}

func (ls *liveSession) endWait() {
	ls.mu.Lock()
	ls.waiting--
	w := ls.waiting
	ls.mu.Unlock()
	if w == 0 {
		ls.setStatus(agentv1.SessionStatus_SESSION_STATUS_WORKING)
	}
}

// close ends the session: interrupts the turn, kills background tasks,
// flushes the transcript and ends subscriptions.
func (ls *liveSession) close(reason string) {
	ls.mu.Lock()
	if ls.closed {
		ls.mu.Unlock()
		return
	}
	ls.closed = true
	ls.mu.Unlock()
	ls.srv.keepAwake().Forget(ls.sess.ID)
	ls.cancel()
	ls.usage.stop()
	ls.sess.Workflows.Shutdown()
	ls.sess.Subagents.Shutdown()
	ls.driver.Stop()
	ls.driver.Wait()
	ls.cancelQuestions()
	ls.bg.Wait()
	ls.usage.stop()
	ls.sess.Agent.SetInteractor(nil)
	ls.sess.SetEndReason(reason)
	ls.sess.Close()
	ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_SessionEnded{SessionEnded: &agentv1.SessionEnded{Reason: reason}}})
	ls.hub.close()
}

// onEvent maps agent events to session events.
func (ls *liveSession) onEvent(e agent.Event) {
	switch e.Kind {
	case agent.EventUser:
		ls.setStatus(agentv1.SessionStatus_SESSION_STATUS_WORKING)
		// Tool results are reported through ToolCallFinished; only plain user
		// content (prompts, injected queued messages, interrupt markers) is sent.
		var content []llm.ContentBlock
		for _, b := range e.Message.Content {
			if b.Type != llm.BlockToolResult {
				content = append(content, b)
			}
		}
		if len(content) == 0 {
			return
		}
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_UserMessage{UserMessage: &agentv1.UserMessage{Uuid: e.UUID, Content: pbconv.Blocks(content), ClientUuids: e.ClientUUIDs}}})
	case agent.EventTurnStarted:
		ls.turnSeq.Add(1)
		ls.mu.Lock()
		ls.idleCompacted = false
		ls.questionAutoSkip = false
		if u := ls.usageLimit; u.GetWrappedUp() || u.GetInterrupted() {
			// "Wrapped up" and "interrupted" described the previous turn.
			u = proto.Clone(u).(*agentv1.UsageLimit)
			u.WrappedUp, u.Interrupted = false, false
			ls.usageLimit = u
		}
		ls.mu.Unlock()
		if ls.usage.monitor != nil {
			ls.usage.monitor.TurnContinues()
		}
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_TurnStarted{TurnStarted: &agentv1.TurnStarted{UserMessageUuid: e.UUID, Model: e.Model}}})
		ls.startTitle()
	case agent.EventStream:
		ls.onStream(e.Raw)
	case agent.EventAssistant:
		am := &agentv1.AssistantMessage{Content: pbconv.Blocks(e.Message.Content)}
		if r := e.Response; r != nil {
			am.MessageId, am.Model, am.StopReason, am.Usage = r.ID, r.Model, pbconv.StopReason(r.StopReason), pbconv.Usage(r.Usage)
		}
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_AssistantMessage{AssistantMessage: am}})
	case agent.EventToolStart:
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_ToolCallStarted{ToolCallStarted: &agentv1.ToolCallStarted{
			ToolUseId: e.ToolUseID, Name: e.ToolName, InputJson: string(e.Input), Summary: toolSummary(e.ToolName, e.Input, ls.sess.Dir()),
		}}})
	case agent.EventToolEnd:
		ls.refreshDiffStats() // any tool may have changed files (a shell command, most of all)
		structured := ""
		if e.Structured != nil {
			if b, err := json.Marshal(e.Structured); err == nil {
				structured = string(b)
			}
		}
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_ToolCallFinished{ToolCallFinished: &agentv1.ToolCallFinished{
			ToolUseId: e.ToolUseID, IsError: e.IsError, Interrupted: e.Interrupted, Content: pbconv.Blocks(e.Content), DurationMs: e.Duration.Milliseconds(),
			StructuredResultJson: structured, Summary: e.Summary, Background: toolBackground(e.Structured),
		}}})
	case agent.EventQueueDrained:
		ls.mu.Lock()
		ls.queue = nil
		ls.mu.Unlock()
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_QueueChanged{QueueChanged: &agentv1.QueueChanged{}}})
		ls.saveHeld()
	case agent.EventRetry:
		text := fmt.Sprintf("Retrying (attempt %d of %d) in %d ms", e.Retry.Attempt, e.Retry.MaxRetries, e.Retry.RetryDelayMs)
		if e.Retry.Error != nil {
			text += ": " + e.Retry.Error.Type
		}
		ls.notice(agentv1.Notice_LEVEL_WARNING, "retry", text)
	case agent.EventTodos:
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_TodosUpdated{TodosUpdated: &agentv1.TodosUpdated{Todos: todosToProto(e.Todos)}}})
	case agent.EventCheckpoint:
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_CheckpointCreated{CheckpointCreated: &agentv1.CheckpointCreated{Checkpoint: checkpointToProto(*e.Checkpoint)}}})
	case agent.EventCompacted:
		tr := map[string]agentv1.Compacted_Trigger{"manual": agentv1.Compacted_TRIGGER_MANUAL, "auto": agentv1.Compacted_TRIGGER_AUTO, "rewind": agentv1.Compacted_TRIGGER_REWIND, "idle": agentv1.Compacted_TRIGGER_IDLE}
		c := e.Compaction
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_Compacted{Compacted: &agentv1.Compacted{Trigger: tr[c.Trigger], TokensBefore: int64(c.TokensBefore), TokensAfter: int64(c.TokensAfter), Summary: c.Summary}}})
	case agent.EventRewound:
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_Rewound{Rewound: rewoundToProto(*e.Rewind)}})
	case agent.EventTask:
		ls.onTask(e.Task)
	case agent.EventModeChanged:
		m, _ := permissions.ParseMode(e.Mode)
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_PermissionModeChanged{PermissionModeChanged: &agentv1.PermissionModeChanged{Mode: modeToProto(m)}}})
		ls.publishInfo()
	case agent.EventUsageLimit:
		ls.onUsageLimit(*e.UsageLimit)
	case agent.EventSubagent:
		ls.refreshDiffStats() // an agent's tools change files too
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_SubagentUpdated{SubagentUpdated: &agentv1.SubagentUpdated{Agent: subagentToProto(*e.Subagent)}}})
	case agent.EventSkill:
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_SkillInvoked{SkillInvoked: skillInvokedProto(e.Skill)}})
	case agent.EventWorkflow:
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_WorkflowUpdated{WorkflowUpdated: &agentv1.WorkflowUpdated{Workflow: workflowToProto(*e.Workflow)}}})
	case agent.EventTaskGraph:
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_TaskGraphUpdated{TaskGraphUpdated: taskGraphProto(e.TaskGraph)}})
	case agent.EventHookRun:
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_HookRun{HookRun: hookRunToProto(*e.HookRun)}})
	case agent.EventNotice:
		lv := map[string]agentv1.Notice_Level{"info": agentv1.Notice_LEVEL_INFO, "warning": agentv1.Notice_LEVEL_WARNING, "error": agentv1.Notice_LEVEL_ERROR}
		ls.notice(lv[e.Notice.Level], e.Notice.Kind, NoticeText(e.Notice))
	}
}

// AutoDecisionNotice is the JSON carried in Notice.text for kind
// "auto_decision" (Notice has no structured payload field): the verdict
// plus "text", the human-readable line.
type AutoDecisionNotice struct {
	agent.AutoDecision
	Text string `json:"text"`
}

// NoticeText renders a Notice for the wire: plain text, or the
// AutoDecisionNotice JSON for auto_decision notices.
func NoticeText(n *agent.Notice) string {
	if n.Kind != agent.NoticeAutoDecision || n.Auto == nil {
		return n.Text
	}
	b, err := json.Marshal(AutoDecisionNotice{AutoDecision: *n.Auto, Text: n.Text})
	if err != nil {
		return n.Text
	}
	return string(b)
}

func (ls *liveSession) onTask(e *tools.TaskEvent) {
	t := e.Task
	switch e.Kind {
	case tools.TaskEventStarted:
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_TaskStarted{TaskStarted: &agentv1.TaskStarted{
			TaskId: t.ID, Pid: int32(t.PID), ToolUseId: t.ToolUseID, Command: t.Command, Description: t.Description, OutputPath: t.OutputPath}}})
	case tools.TaskEventOutput:
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_TaskOutput{TaskOutput: &agentv1.TaskOutput{TaskId: t.ID, Text: e.Text}}})
	case tools.TaskEventFinished:
		reasons := map[tools.TaskFinishReason]agentv1.TaskFinished_Reason{
			tools.TaskExited: agentv1.TaskFinished_REASON_EXITED, tools.TaskStopped: agentv1.TaskFinished_REASON_STOPPED,
			tools.TaskTimeLimit: agentv1.TaskFinished_REASON_TIME_LIMIT, tools.TaskSessionClosed: agentv1.TaskFinished_REASON_SESSION_CLOSED,
		}
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_TaskFinished{TaskFinished: &agentv1.TaskFinished{
			TaskId: t.ID, Reason: reasons[t.Reason], ExitCode: int32(t.ExitCode), DurationMs: t.Duration.Milliseconds()}}})
	}
}

func (ls *liveSession) onResult(res agent.TurnResult) {
	ls.mu.Lock()
	ls.lastResult = res
	ls.mu.Unlock()
	tf := &agentv1.TurnFinished{
		NumTurns: int32(res.NumTurns), Usage: pbconv.Usage(res.Usage), CostUsd: res.CostUSD,
		DurationMs: res.Duration.Milliseconds(), ErrorMessage: strings.Join(res.Errors, "; "),
	}
	switch {
	case res.Interrupted:
		ls.cancelQuestions()
		tf.Result = agentv1.TurnFinished_RESULT_INTERRUPTED
	case res.Subtype == agent.SubtypeSuccess:
		tf.Result = agentv1.TurnFinished_RESULT_SUCCESS
	case res.Subtype == agent.SubtypeErrorMaxTurns:
		tf.Result = agentv1.TurnFinished_RESULT_ERROR_MAX_TURNS
	default:
		tf.Result = agentv1.TurnFinished_RESULT_ERROR_DURING_EXECUTION
	}
	ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_TurnFinished{TurnFinished: tf}})
	ls.computerTurnEnded()
	if ls.srv.ctx.Err() == nil && (ls.sess.Agent.QueueLen() == 0 || ls.driver.Held()) {
		ls.setStatus(agentv1.SessionStatus_SESSION_STATUS_IDLE)
	}
	ls.refreshDiffStats()
	ls.startTitle() // fallback when the prompt carried no usable text
	ls.reportToParent(res)
	ls.drainNotes()
	ls.goalAfterTurn(res)
	ls.afterAttemptTurn()
	ls.srv.nudgeScheduler()
}

func (ls *liveSession) lastTurn() agent.TurnResult {
	ls.mu.Lock()
	defer ls.mu.Unlock()
	return ls.lastResult
}

// refreshDiffStats measures the session's changes in the background and publishes SessionUpdated when they changed.
// One measurement runs at a time; asking during one measures again a moment after it, so a burst of tools costs a
// few measurements, not one each.
func (ls *liveSession) refreshDiffStats() {
	ls.mu.Lock()
	if ls.closed {
		ls.mu.Unlock()
		return
	}
	if ls.diffRunning {
		ls.diffAgain = true
		ls.mu.Unlock()
		return
	}
	ls.diffRunning = true
	ls.bg.Add(1)
	ls.mu.Unlock()
	go func() {
		defer ls.bg.Done()
		for {
			ds := sessionDiffStats(ls.ctx, ls.diffSources())
			if ls.ctx.Err() == nil && ds != nil {
				ls.setDiffStats(ds)
			}
			ls.mu.Lock()
			again := ls.diffAgain && !ls.closed && ls.ctx.Err() == nil
			ls.diffAgain = false
			ls.diffRunning = again
			ls.mu.Unlock()
			if !again {
				return
			}
			select {
			case <-time.After(diffRefreshGap):
			case <-ls.ctx.Done():
				ls.mu.Lock()
				ls.diffRunning = false
				ls.mu.Unlock()
				return
			}
		}
	}()
}

// setDiffStats records the session's change counts and publishes them when they changed.
func (ls *liveSession) setDiffStats(ds *agentv1.DiffStats) {
	ls.mu.Lock()
	changed := !proto.Equal(ds, ls.diff)
	ls.diff = ds
	ls.mu.Unlock()
	if changed {
		ls.publishInfo()
		ls.syncDiffStats(ds)
	}
}

func (ls *liveSession) syncDiffStats(ds *agentv1.DiffStats) {
	if ds == nil {
		return
	}
	ls.syncMeta(func(m *syncclient.SessionMeta) {
		m.DiffStats = &syncclient.DiffStats{FilesChanged: ds.FilesChanged, Additions: ds.Additions, Deletions: ds.Deletions}
	})
}

// Ask implements permissions.Asker: it publishes a PermissionRequest and
// waits for RespondToPermission.
func (ls *liveSession) Ask(ctx context.Context, req permissions.Request) (permissions.Decision, error) {
	return ls.ask(ctx, req, ls.sess.IDE != nil && ls.sess.IDEConfig().Diffs)
}

// ask publishes the prompt; withEditor also opens the change in the editor's diff, and the first answer wins.
func (ls *liveSession) ask(ctx context.Context, req permissions.Request, withEditor bool) (permissions.Decision, error) {
	id := newUUID("perm_")
	p := &pendingPermission{ch: make(chan permissionAnswer, 1), suggestions: req.Suggestions}
	ls.mu.Lock()
	ls.pendingPerm[id] = p
	ls.mu.Unlock()
	defer func() {
		ls.mu.Lock()
		delete(ls.pendingPerm, id)
		ls.mu.Unlock()
	}()
	pr := &agentv1.PermissionRequest{RequestId: id, ToolUseId: req.ToolUseID, ToolName: req.PromptName(), InputJson: string(req.Input),
		SuggestedRules: req.Suggestions, Reason: req.Reason, AgentId: req.AgentID, AgentName: req.AgentName}
	ls.beginWait()
	defer ls.endWait()
	ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_PermissionRequest{PermissionRequest: pr}})
	var fromEditor <-chan editorAnswer
	if withEditor {
		ch, closeDiff := ls.openEditorDiff(ctx, req)
		defer closeDiff()
		fromEditor = ch
	}
	for {
		select {
		case <-ctx.Done():
			ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_PermissionResolved{PermissionResolved: &agentv1.PermissionResolved{
				RequestId: id, Decision: agentv1.RespondToPermissionRequest_DECISION_DENY, ResolvedBy: "interrupt"}}})
			return permissions.Decision{}, ctx.Err()
		case a := <-p.ch:
			ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_PermissionResolved{PermissionResolved: &agentv1.PermissionResolved{
				RequestId: id, Decision: a.decision, ResolvedBy: "local"}}})
			if a.d.Behavior == permissions.Allow {
				ls.noteAnswered(req)
			}
			return a.d, nil
		case a := <-fromEditor:
			fromEditor = nil // whatever it says, the editor has spoken
			if d, decision, ok := answerFromEditor(a); ok {
				ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_PermissionResolved{PermissionResolved: &agentv1.PermissionResolved{
					RequestId: id, Decision: decision, ResolvedBy: "editor"}}})
				if d.Behavior == permissions.Allow {
					ls.noteAnswered(req)
				}
				return d, nil
			}
		}
	}
}

// ProposePlan implements tools.Interactor (ExitPlanMode).
func (ls *liveSession) ProposePlan(ctx context.Context, toolUseID, plan, path string) (tools.PlanResponse, error) {
	id := newUUID("plan_")
	ch := make(chan planAnswer, 1)
	ls.mu.Lock()
	ls.pendingPlan[id] = ch
	ls.mu.Unlock()
	defer func() {
		ls.mu.Lock()
		delete(ls.pendingPlan, id)
		ls.mu.Unlock()
	}()
	ls.beginWait()
	defer ls.endWait()
	ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_PlanProposed{PlanProposed: &agentv1.PlanProposed{RequestId: id, ToolUseId: toolUseID, Plan: plan, PlanFilePath: path}}})
	ls.sess.Hooks.Fire(hooks.Notification, "plan_approval", hooks.Input{NotificationType: "plan_approval", Title: "Plan ready", Message: "A plan waits for your approval."})
	select {
	case <-ctx.Done():
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_PlanResolved{PlanResolved: &agentv1.PlanResolved{RequestId: id, ResolvedBy: "interrupt"}}})
		return tools.PlanResponse{}, ctx.Err()
	case a := <-ch:
		ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_PlanResolved{PlanResolved: &agentv1.PlanResolved{RequestId: id, Decision: a.decision, ResolvedBy: "local"}}})
		return a.resp, nil
	}
}

// showKinds maps tools.ShowTarget kinds to the proto enum.
var showKinds = map[string]agentv1.ShowRequested_Kind{
	tools.ShowFile:     agentv1.ShowRequested_KIND_FILE,
	tools.ShowDiff:     agentv1.ShowRequested_KIND_DIFF,
	tools.ShowURL:      agentv1.ShowRequested_KIND_URL,
	tools.ShowTerminal: agentv1.ShowRequested_KIND_TERMINAL,
}

// Show implements tools.Shower: it publishes ShowRequested and reports
// whether a subscriber (a frontend, or the relay mirror) sees it now.
// RendersHTML reports whether the frontends draw Visual tool calls (the
// terminal UI does not).
func (ls *liveSession) RendersHTML() bool { return !ls.srv.NoPanes }

func (ls *liveSession) Show(toolUseID string, t tools.ShowTarget) tools.ShowStatus {
	if ls.srv.NoPanes {
		return tools.ShowUnavailable
	}
	ls.publish(&agentv1.SessionEvent{Event: &agentv1.SessionEvent_ShowRequested{ShowRequested: &agentv1.ShowRequested{
		ToolUseId: toolUseID, Kind: showKinds[t.Kind], Path: t.Path, LineStart: int32(t.LineStart), LineEnd: int32(t.LineEnd), Url: t.URL, TerminalId: t.TerminalID,
	}}})
	if !ls.hub.watched() {
		return tools.ShowPending
	}
	return tools.ShowOpened
}

// toolSummary renders a short label such as "Read src/main.go".
func toolSummary(name string, input []byte, cwd string) string {
	rel := func(p string) string {
		if r, err := filepath.Rel(cwd, p); err == nil && !strings.HasPrefix(r, "..") {
			return r
		}
		return p
	}
	switch name {
	case "Read", "Write", "Edit":
		return name + " " + rel(tools.FilePath(input))
	case "Bash", tools.PowerShellToolName:
		c := tools.BashCommand(input)
		c = truncateRunes(c, 80)
		return name + " " + c
	case "Glob", "Grep":
		return name + " " + jsonField(input, "pattern")
	case "Agent":
		return "Agent " + truncateRunes(jsonField(input, "description"), 80)
	case "SendMessage":
		return "SendMessage " + jsonField(input, "to")
	case "Skill":
		return "Skill " + jsonField(input, "skill")
	case "NotebookEdit", "DocumentRead", "DocumentEdit", "ImageGeneration", "ImageGenerate":
		return name + " " + rel(tools.FilePath(input))
	case "LSP":
		what := "LSP " + jsonField(input, "operation") + " "
		if q := jsonField(input, "query"); q != "" {
			return what + truncateRunes(q, 80)
		}
		return what + rel(tools.FilePath(input))
	case "TaskStop", "TaskOutput":
		return name + " " + jsonField(input, "task_id")
	case "Wait":
		var w struct {
			TaskID string `json:"task_id"`
			Port   *int   `json:"port"`
			Host   string `json:"host"`
			Path   string `json:"path"`
		}
		_ = json.Unmarshal(input, &w)
		switch {
		case w.Port != nil && w.Host != "":
			return fmt.Sprintf("Wait port %s:%d", w.Host, *w.Port)
		case w.Port != nil:
			return fmt.Sprintf("Wait port %d", *w.Port)
		case w.Path != "":
			return "Wait " + rel(w.Path)
		case w.TaskID != "":
			return "Wait task " + w.TaskID
		}
	case "PreviewStart":
		if n := jsonField(input, "name"); n != "" {
			return "Preview " + n
		}
		return "Preview " + truncateRunes(jsonField(input, "url"), 80)
	case "TerminalRun":
		return "TerminalRun " + truncateRunes(jsonField(input, "command"), 80)
	case "BrowserNavigate":
		if u := jsonField(input, "url"); u != "" {
			return "Browser " + truncateRunes(u, 80)
		}
		return "Browser " + jsonField(input, "action")
	case "BrowserClick", "BrowserType", "BrowserScroll":
		if r := jsonField(input, "ref"); r != "" {
			return name + " " + r
		}
	case "BrowserKey":
		return "BrowserKey " + truncateRunes(jsonField(input, "keys"), 60)
	case "BrowserTabs":
		return "BrowserTabs " + jsonField(input, "action")
	case "SessionStart", "SessionHandoff", "MarkChapter":
		return name + " " + truncateRunes(jsonField(input, "title"), 80)
	case "SessionSend":
		return name + " " + jsonField(input, "to")
	case "Show":
		if t := jsonField(input, "url"); t != "" {
			return "Show " + t
		}
		if p := jsonField(input, "path"); p != "" {
			return "Show " + rel(p)
		}
		return "Show " + jsonField(input, "target")
	}
	return name
}

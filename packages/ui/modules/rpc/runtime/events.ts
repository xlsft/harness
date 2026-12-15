// Small builder for harness.agent.v1.SessionEvent sequences, used by the mock transport and the tests.

import { tt } from '~~/modules/locales/runtime'
import type { ComputerAccessTier } from '~/gen/harness/agent/v1/computer_use_pb'
import { create } from '@bufbuild/protobuf'
import { messageContent, type OutgoingAttachment } from '~/lib/session/attachments'
import type { SubagentState, SubagentStepStatus } from '~/gen/harness/agent/v1/subagents_pb'
import type { HookRun_Status } from '~/gen/harness/agent/v1/hooks_pb'
import type { WorktreeSetup_State, WorktreeSetupStep_Status } from '~/gen/harness/agent/v1/worktree_setup_pb'
import {
  Compacted_Trigger,
  Notice_Level,
  QuestionItem_Type,
  QuestionOutcome,
  SessionEventSchema,
  SessionInfoSchema,
  ShowRequested_Kind,
  TaskFinished_Reason,
  Todo_Status,
  TurnFinished_Result,
  UsageLimit_State
} from '~/gen/harness/agent/v1/agent_pb'
import type {
  BackgroundReason,
  PermissionMode,
  RespondToPermissionRequest_Decision,
  RespondToPlanRequest_Decision,
  SessionEvent,
  SessionInfo
} from '~/gen/harness/agent/v1/agent_pb'
import { UserShellFinished_Reason } from '~/gen/harness/agent/v1/shell_pb'
import { ContentBlockSchema, StopReason, type ContentBlock } from '~/gen/harness/llm/v1/content_pb'

type EventCase = SessionEvent['event']

export interface QuestionInit {
  question: string
  header: string
  type?: 'single' | 'multi' | 'text' | 'yes_no'
  multiSelect?: boolean
  options?: { label: string, description?: string, recommended?: boolean }[]
  min?: number
  max?: number
  allowOther?: boolean
}

export interface UsageInit {
  input?: number
  output?: number
  cacheRead?: number
}

export interface UsageLimitInit {
  state: 'near' | 'wrap_up' | 'reached' | 'cleared'
  providerId?: string
  providerName?: string
  windowLabel?: string
  usedPercent?: number
  resetsAt?: string
  balanceText?: string
  wrappedUp?: boolean
  interrupted?: boolean
  autoContinue?: boolean
}

export interface UserShellInit {
  command: string
  cwd: string
  exitCode: number
  durationMs: number
  stdout?: string
  stderr?: string
  reason?: 'exited' | 'stopped' | 'time_limit' | 'failed'
  truncated?: boolean
  error?: string
}

export type AssistantPart
  = | { thinking: string }
    | { text: string }
    | { toolUse: { id: string, name: string, input: Record<string, unknown> } }

export function text(t: string): ContentBlock {
  return create(ContentBlockSchema, { block: { case: 'text', value: { text: t } } })
}

function usage(u?: UsageInit) {
  return {
    inputTokens: BigInt(u?.input ?? 0),
    outputTokens: BigInt(u?.output ?? 0),
    cacheReadInputTokens: BigInt(u?.cacheRead ?? 0),
    cacheCreationInputTokens: 0n
  }
}

export function sessionInfo(init: Parameters<typeof create<typeof SessionInfoSchema>>[1]): SessionInfo {
  return create(SessionInfoSchema, init)
}

export class EventBuilder {
  seq: number
  t: number
  readonly events: SessionEvent[] = []

  constructor(readonly sessionId: string, startMs: number, startSeq = 0) {
    this.t = startMs
    this.seq = startSeq
  }

  // Advance the clock (ms) before the next event.
  wait(ms: number) {
    this.t += ms
    return this
  }

  at(ms: number) {
    this.t = ms
    return this
  }

  private emit(event: EventCase, durable = true): SessionEvent {
    if (durable) this.seq += 1
    const ev = create(SessionEventSchema, {
      seq: BigInt(this.seq),
      sessionId: this.sessionId,
      timestamp: new Date(this.t).toISOString(),
      event: event as never
    })
    this.events.push(ev)
    return ev
  }

  sessionUpdated(info: SessionInfo) {
    return this.emit({ case: 'sessionUpdated', value: info })
  }

  // clientUuids: the frontend ids of the messages this entry carries (read receipts).
  user(uuid: string, body: string, clientUuids: string[] = [], attachments: OutgoingAttachment[] = []) {
    return this.emit({ case: 'userMessage', value: { uuid, content: messageContent(body, attachments), clientUuids } as never })
  }

  turnStarted(userMessageUuid: string, model: string) {
    return this.emit({ case: 'turnStarted', value: { userMessageUuid, model } as never })
  }

  delta(messageId: string, index: number, kind: 'text' | 'thinking', value: string) {
    return this.emit({ case: 'assistantDelta', value: { messageId, index, delta: { case: kind, value } } as never }, false)
  }

  assistant(messageId: string, model: string, parts: AssistantPart[], u?: UsageInit) {
    const content = parts.map((p) => {
      if ('thinking' in p) return create(ContentBlockSchema, { block: { case: 'thinking', value: { thinking: p.thinking } } })
      if ('text' in p) return text(p.text)
      return create(ContentBlockSchema, { block: { case: 'toolUse', value: { id: p.toolUse.id, name: p.toolUse.name, inputJson: JSON.stringify(p.toolUse.input) } } })
    })
    const hasTools = parts.some(p => 'toolUse' in p)
    return this.emit({
      case: 'assistantMessage',
      value: { messageId, model, content, stopReason: hasTools ? StopReason.TOOL_USE : StopReason.END_TURN, usage: usage(u) } as never
    })
  }

  toolStarted(toolUseId: string, name: string, input: Record<string, unknown>, summary: string) {
    return this.emit({ case: 'toolCallStarted', value: { toolUseId, name, inputJson: JSON.stringify(input), summary } as never })
  }

  // The model-written label of a call (Bash), sent shortly after the call starts.
  toolTitle(toolUseId: string, title: string) {
    return this.emit({ case: 'toolTitle', value: { toolUseId, title } as never })
  }

  toolFinished(toolUseId: string, o: { output?: string, result?: unknown, summary?: string, durationMs?: number, isError?: boolean, interrupted?: boolean, background?: { taskId: string, reason: BackgroundReason } } = {}) {
    return this.emit({
      case: 'toolCallFinished',
      value: {
        toolUseId,
        isError: !!o.isError,
        interrupted: !!o.interrupted,
        content: o.output ? [text(o.output)] : [],
        durationMs: BigInt(o.durationMs ?? 0),
        structuredResultJson: o.result ? JSON.stringify(o.result) : '',
        summary: o.summary ?? '',
        background: o.background
      } as never
    })
  }

  computerAccessRequested(requestId: string, toolUseId: string, reason: string, apps: { id: string, name: string, tier: ComputerAccessTier, tierNote: string }[], missingPermissions: { id: string, name: string, granted: boolean, howToGrant: string, description?: string, settingsUrl?: string }[] = []) {
    return this.emit({ case: 'computerAccessRequested', value: { requestId, toolUseId, reason, apps, missingPermissions } as never })
  }

  computerAccessResolved(requestId: string, approvedAppIds: string[], resolvedBy = 'local') {
    return this.emit({ case: 'computerAccessResolved', value: { requestId, approvedAppIds, resolvedBy } as never })
  }

  computerUseState(controlling: boolean, action: string, grants: { appId: string, appName: string, tier: ComputerAccessTier }[]) {
    return this.emit({ case: 'computerUseState', value: { controlling, action, grants } as never })
  }

  demoRecordingState(recording: boolean, recordingId: string, steps: number, apps: { id: string, name: string, tier: ComputerAccessTier }[], lastStep = '', hotkey = '⌃⌥⌘.') {
    return this.emit({ case: 'demoRecordingState', value: { recording, recordingId, steps, apps: apps.map(a => ({ ...a, tierNote: '' })), hotkey, lastStep, startedAt: '' } as never })
  }

  demoSkillReviewRequested(requestId: string, toolUseId: string, recordingId: string, name: string, content: string, scope = 'project', projectPath = '', personalPath = '') {
    return this.emit({ case: 'demoSkillReviewRequested', value: { requestId, toolUseId, recordingId, name, scope, content, projectPath, personalPath } as never })
  }

  demoSkillReviewResolved(requestId: string, saved: boolean, scope = 'project', resolvedBy = 'local') {
    return this.emit({ case: 'demoSkillReviewResolved', value: { requestId, saved, scope, resolvedBy } as never })
  }

  simulatorActivity(udid: string, action: string) {
    return this.emit({ case: 'simulatorActivity', value: { udid, action } as never })
  }

  toolFinishedWithImage(toolUseId: string, output: string, data: Uint8Array, mediaType: string) {
    const ev = this.toolFinished(toolUseId, { output, summary: output })
    if (ev.event.case === 'toolCallFinished') ev.event.value.content.push({ block: { case: 'image', value: { data, mediaType } } } as never)
    return ev
  }

  permissionRequest(requestId: string, toolUseId: string, toolName: string, input: Record<string, unknown>, suggestedRules: string[], reason: string) {
    return this.emit({ case: 'permissionRequest', value: { requestId, toolUseId, toolName, inputJson: JSON.stringify(input), suggestedRules, reason } as never })
  }

  permissionResolved(requestId: string, decision: RespondToPermissionRequest_Decision, resolvedBy = 'local') {
    return this.emit({ case: 'permissionResolved', value: { requestId, decision, resolvedBy } as never })
  }

  // Typed questions; without a type an item is sent the way an older client sends it (multi_select only).
  question(requestId: string, toolUseId: string, items: QuestionInit[]) {
    const TYPE = { single: QuestionItem_Type.SINGLE, multi: QuestionItem_Type.MULTI, text: QuestionItem_Type.TEXT, yes_no: QuestionItem_Type.YES_NO }
    return this.emit({ case: 'question', value: { requestId, toolUseId, items: items.map(i => ({
      question: i.question,
      header: i.header,
      type: i.type ? TYPE[i.type] : QuestionItem_Type.UNSPECIFIED,
      multiSelect: i.type ? i.type === 'multi' : !!i.multiSelect,
      options: (i.type === 'yes_no' && !i.options ? [{ label: tt('Yes') }, { label: tt('No') }] : i.options ?? [])
        .map(o => ({ label: o.label, description: o.description ?? '', recommended: !!o.recommended })),
      min: i.min ?? 0,
      max: i.max ?? 0,
      allowOther: i.type ? i.allowOther ?? i.type !== 'text' : false
    })) } as never })
  }

  questionResolved(requestId: string, resolvedBy = 'local', outcome: QuestionOutcome = QuestionOutcome.ANSWERED,
    answers: { selected?: string[], text?: string, skipped?: boolean }[] = [], message = '') {
    return this.emit({ case: 'questionResolved', value: { requestId, resolvedBy, outcome, message,
      answers: answers.map(a => ({ selected: a.selected ?? [], text: a.text ?? '', skipped: !!a.skipped })) } as never })
  }

  planProposed(requestId: string, toolUseId: string, plan: string, planFilePath: string) {
    return this.emit({ case: 'planProposed', value: { requestId, toolUseId, plan, planFilePath } as never })
  }

  planResolved(requestId: string, decision: RespondToPlanRequest_Decision, resolvedBy = 'local') {
    return this.emit({ case: 'planResolved', value: { requestId, decision, resolvedBy } as never })
  }

  show(toolUseId: string, target: { file: string, lines?: [number, number] } | { diff: string } | { url: string }) {
    const value = 'file' in target
      ? { toolUseId, kind: ShowRequested_Kind.FILE, path: target.file, lineStart: target.lines?.[0] ?? 0, lineEnd: target.lines?.[1] ?? 0, url: '' }
      : 'diff' in target
        ? { toolUseId, kind: ShowRequested_Kind.DIFF, path: target.diff, lineStart: 0, lineEnd: 0, url: '' }
        : { toolUseId, kind: ShowRequested_Kind.URL, path: '', lineStart: 0, lineEnd: 0, url: target.url }
    return this.emit({ case: 'showRequested', value: value as never })
  }

  userNotification(id: string, title: string, body: string) {
    return this.emit({ case: 'userNotification', value: { id, title, body } as never })
  }

  queue(messages: { uuid: string, text: string, queuedAt?: number, held?: boolean, attachments?: OutgoingAttachment[] }[]) {
    return this.emit({ case: 'queueChanged', value: { queued: messages.map(m => ({ uuid: m.uuid, content: messageContent(m.text, m.attachments), queuedAt: m.queuedAt ? new Date(m.queuedAt).toISOString() : '', held: !!m.held })) } as never })
  }

  checkpoint(id: string, preview = '') {
    return this.emit({ case: 'checkpointCreated', value: { checkpoint: { id, userMessageUuid: id, promptPreview: preview, createdAt: new Date(this.t).toISOString(), hasCodeChanges: false } } as never })
  }

  rewound(checkpointId: string, mode: number, restoredPrompt = '', filesRestored = 0) {
    return this.emit({ case: 'rewound', value: { checkpointId, mode, restoredPrompt, filesRestored, filesSkipped: 0 } as never })
  }

  todos(list: { content: string, activeForm: string, status: 'pending' | 'in_progress' | 'completed', agentIds?: string[], taskIds?: string[] }[]) {
    const st = { pending: Todo_Status.PENDING, in_progress: Todo_Status.IN_PROGRESS, completed: Todo_Status.COMPLETED }
    return this.emit({ case: 'todosUpdated', value: { todos: list.map(t => ({ content: t.content, activeForm: t.activeForm, status: st[t.status], agentIds: t.agentIds ?? [], taskIds: t.taskIds ?? [] })) } as never })
  }

  turnFinished(result: 'success' | 'interrupted' | 'error', o: { durationMs?: number, costUsd?: number, usage?: UsageInit, numTurns?: number, error?: string } = {}) {
    const r = { success: TurnFinished_Result.SUCCESS, interrupted: TurnFinished_Result.INTERRUPTED, error: TurnFinished_Result.ERROR_DURING_EXECUTION }[result]
    return this.emit({
      case: 'turnFinished',
      value: { result: r, numTurns: o.numTurns ?? 1, usage: usage(o.usage), costUsd: o.costUsd ?? 0, durationMs: BigInt(o.durationMs ?? 0), errorMessage: o.error ?? '' } as never
    })
  }

  slashResult(uuid: string, name: string, o: { text?: string, action?: number, newSessionId?: string, isError?: boolean } = {}) {
    return this.emit({ case: 'slashCommandResult', value: { uuid, name, text: o.text ?? '', isError: !!o.isError, action: o.action ?? 0, newSessionId: o.newSessionId ?? '' } as never })
  }

  skillInvoked(name: string, o: { toolUseId?: string, source?: string, model?: string, agentId?: string } = {}) {
    return this.emit({ case: 'skillInvoked', value: { name, kind: 2, source: o.source ?? 'project', arguments: '', toolUseId: o.toolUseId ?? '', allowedTools: [], model: o.model ?? '', effort: '', agentId: o.agentId ?? '' } as never })
  }

  notice(level: 'info' | 'warning' | 'error', kind: string, body: string | Record<string, unknown>) {
    const l = { info: Notice_Level.INFO, warning: Notice_Level.WARNING, error: Notice_Level.ERROR }[level]
    return this.emit({ case: 'notice', value: { level: l, kind, text: typeof body === 'string' ? body : JSON.stringify(body) } as never })
  }

  hookRun(runId: string, event: string, command: string, status: HookRun_Status, o: { output?: string, decision?: string, durationMs?: number, toolName?: string, toolUseId?: string, source?: string, exitCode?: number } = {}) {
    return this.emit({ case: 'hookRun', value: { runId, event, handlerType: 'command', command, matcher: '', source: o.source ?? 'project', status, exitCode: o.exitCode, output: o.output ?? '', decision: o.decision ?? '',
      durationMs: BigInt(o.durationMs ?? 0), toolName: o.toolName ?? '', toolUseId: o.toolUseId ?? '', agentId: '', async: false } as never })
  }

  worktreeSetup(id: string, state: WorktreeSetup_State, steps: { command: string, dir?: string, status: WorktreeSetupStep_Status, exitCode?: number, output?: string }[], o: { worktreePath?: string, suggestedConfig?: string, error?: string } = {}) {
    return this.emit({ case: 'worktreeSetupUpdated', value: { setup: {
      id, state, worktreePath: o.worktreePath ?? '/repo/.harness/worktrees/w', configPath: '/repo/.harness/worktree.json', agentId: '',
      suggestedConfig: o.suggestedConfig ?? '', durationMs: 0n, error: o.error ?? '',
      steps: steps.map(st => ({ command: st.command, dir: st.dir ?? '.', status: st.status, exitCode: st.exitCode ?? -1, output: st.output ?? '',
        durationMs: 0n, error: '', manager: '', timeoutMs: 0n }))
    } } as never })
  }

  vcsHooksSuggested(vcs: string, root: string) {
    return this.emit({ case: 'vcsHooksSuggested', value: { vcs, root } as never })
  }

  subagent(id: string, toolUseId: string, name: string, type: string, model: string, state: SubagentState, o: { toolCalls?: number, steps?: { tool: string, target: string, status: SubagentStepStatus }[] } = {}) {
    return this.emit({ case: 'subagentUpdated', value: { agent: {
      id, parentId: '', toolUseId, name, type, model, state, currentTool: '', toolCalls: o.toolCalls ?? 0,
      steps: (o.steps ?? []).map((st, i) => ({ toolUseId: `${id}-${i}`, ...st })),
      inputTokens: 0n, outputTokens: 0n, costUsd: 0, startedAt: new Date(this.t).toISOString(), finishedAt: '', report: '', error: '', worktreePath: '', worktreeBranch: ''
    } } as never })
  }

  taskStarted(taskId: string, toolUseId: string, command: string, description: string) {
    return this.emit({ case: 'taskStarted', value: { taskId, toolUseId, command, description, outputPath: `/tmp/harness/tasks/${taskId}.log` } as never })
  }

  taskOutput(taskId: string, body: string) {
    return this.emit({ case: 'taskOutput', value: { taskId, text: body } as never })
  }

  taskFinished(taskId: string, exitCode: number, durationMs: number, stopped = false) {
    return this.emit({
      case: 'taskFinished',
      value: { taskId, reason: stopped ? TaskFinished_Reason.STOPPED : TaskFinished_Reason.EXITED, exitCode, durationMs: BigInt(durationMs) } as never
    })
  }

  userShellStarted(commandId: string, command: string, cwd: string) {
    return this.emit({ case: 'userShellStarted', value: { commandId, command, cwd } as never })
  }

  userShellOutput(commandId: string, body: string) {
    return this.emit({ case: 'userShellOutput', value: { commandId, text: body } as never })
  }

  userShellFinished(commandId: string, o: UserShellInit) {
    const reason = { exited: UserShellFinished_Reason.EXITED, stopped: UserShellFinished_Reason.STOPPED, time_limit: UserShellFinished_Reason.TIME_LIMIT,
      failed: UserShellFinished_Reason.FAILED }[o.reason ?? 'exited']
    return this.emit({ case: 'userShellFinished', value: { commandId, reason, exitCode: o.exitCode, durationMs: BigInt(o.durationMs), stdout: o.stdout ?? '',
      stderr: o.stderr ?? '', truncated: !!o.truncated, error: o.error ?? '', cwd: o.cwd, command: o.command } as never })
  }

  compacted(before: number, after: number, auto = false) {
    return this.emit({ case: 'compacted', value: { trigger: auto ? Compacted_Trigger.AUTO : Compacted_Trigger.MANUAL, tokensBefore: BigInt(before), tokensAfter: BigInt(after) } as never })
  }

  usageLimit(u: UsageLimitInit) {
    const state = { near: UsageLimit_State.NEAR, wrap_up: UsageLimit_State.WRAP_UP, reached: UsageLimit_State.REACHED, cleared: UsageLimit_State.CLEARED }[u.state]
    return this.emit({ case: 'usageLimit', value: { state, providerId: u.providerId ?? '', providerName: u.providerName ?? '', windowLabel: u.windowLabel ?? '',
      usedPercent: u.usedPercent ?? 0, resetsAt: u.resetsAt ?? '', balanceText: u.balanceText ?? '', wrappedUp: !!u.wrappedUp, interrupted: !!u.interrupted, autoContinue: !!u.autoContinue } as never })
  }

  permissionModeChanged(mode: PermissionMode) {
    return this.emit({ case: 'permissionModeChanged', value: { mode } as never })
  }

  sessionEnded(reason: string) {
    return this.emit({ case: 'sessionEnded', value: { reason } as never })
  }
}

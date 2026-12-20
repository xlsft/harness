import { CloudService } from '~/gen/harness/cloud/v1/cloud_pb'
// ConnectTransport: AgentService over connect-web (server streaming for Subscribe, unary for commands).
// The base URL comes from runtime config (NUXT_PUBLIC_AGENT_URL): `harness-client serve --listen 127.0.0.1:<port>`
// serves it. Every call carries `Authorization: Bearer <token>` when a token is given (see token.ts).

import { DeviceAuthService } from '~/gen/harness/auth/v1/auth_pb'
import { createServerMonitor } from './server.monitor'
import { formatModelPrice } from '~/lib/session/catalog'
import { doctorReport } from '~/lib/doctor'
import { ResolveSessionProposalRequest_Action } from '~/gen/harness/agent/v1/session_links_pb'
import type { InboxApi, ProjectRunsApi } from '~/lib/inbox/types'
import type { ComputerUseStatus } from '~/gen/harness/agent/v1/computer_use_pb'
import { permissionVM, profileMessage, profileVM, tierName } from '~/lib/session/computer'
import type { ComputerProfileVM, EffortName, QuestionReply } from '~/lib/session/types'
import { messageContent, type OutgoingAttachment } from '~/lib/session/attachments'
import type { SlashCatalog, SlashTarget } from '~/lib/session/slashCommands'
import { ConfiguredHook_Status } from '~/gen/harness/agent/v1/hooks_pb'
import type { ConfiguredHookVM, DeviceSettings, ComputerUseStatusVM, SimulatorInputVM, SimulatorFrameVM, ModelInfo, NewSessionOptions, PullRequestInput, SandboxStatus, SessionPatch, SessionTransport, SubscribeHandlers, UserPreferences } from './types'
import type { Interceptor, Transport } from '@connectrpc/connect'
import { AgentCommands } from '~/gen/harness/agent/v1/agent_commands'
import { createServiceResolver } from './client'
import { createConnectTransport } from '@connectrpc/connect-web'
import {
  AgentService,
  QuestionOutcome,
  type InitializeResponse,
  type RewindRequest_Mode,
  type SendUserMessageRequest_Delivery,
  type UserPreferences as UserPreferences_pb
} from '~/gen/harness/agent/v1/agent_pb'
import { Effort } from '~/gen/harness/llm/v1/content_pb'
import { contextUsageFromProto } from '~/lib/session/context'
import { backgroundReasonPb } from '~/lib/session/protocol/backgroundReason'
import { ConnectProvidersApi } from '~/lib/providers/connect'
import { ConnectUsersApi } from '~/lib/users/connect'
import { ConnectEnterpriseApi } from '~/lib/enterprise/connect'
import { ConnectUsageApi } from '~/lib/usage/connect'
import { ConnectTerminalsApi } from '~/lib/terminal/connect'
import { ConnectSideChatsApi } from '~/lib/sidechat/connect'
import { ConnectFilesApi, diffBaseMessage, diffBasesView, sessionDiffView, sessionFileDiffView } from '~/lib/files/connect'
import type { DiffBaseChoice } from '~/lib/files/sessionDiff'
import { ConnectSpeechApi } from '~/lib/speech/connect'
import { ConnectLocalModelsApi } from './localModels'
import { ConnectClaudeImportApi } from '~/lib/import/connect'
import { ConnectProjectImportApi } from '~/lib/import/project'
import { ConnectImportSourcesApi } from '~/lib/import/sources'
import { ConnectLimitsApi } from '~/lib/limits/connect'
import { ConnectPluginsApi } from '~/lib/plugins/connect'
import { newUuid } from '~~/modules/platform/identity'
import { CommandAck_Outcome, RelayService, type CommandResult } from '~/gen/harness/relay/v1/relay_pb'
import { InboxService } from '~/gen/harness/relay/v1/inbox_pb'
import { ConnectLibraryApi } from '~/lib/library/connect'
import { ConnectIssuesApi } from '~/lib/issues/connect'
import { ConnectBrowserApi } from '~/lib/browser/connect'

const EFFORT_NAME: Partial<Record<Effort, EffortName>> = {
  [Effort.LOW]: 'low',
  [Effort.MEDIUM]: 'medium',
  [Effort.HIGH]: 'high',
  [Effort.XHIGH]: 'xhigh',
  [Effort.MAX]: 'max'
}

function preferencesVM(p: UserPreferences_pb | undefined): UserPreferences {
  const b = p?.sandbox
  const m = p?.managedPolicy
  return { autoMemoryEnabled: p?.autoMemoryEnabled ?? true, managedPolicy: { chatAppsDisabled: m?.chatAppsDisabled ?? false, remoteStartsDisabled: m?.remoteStartsDisabled ?? false, active: m?.active ?? false, allowRules: m?.allowRules ?? [], askRules: m?.askRules ?? [], denyRules: m?.denyRules ?? [], managedRulesOnly: m?.managedRulesOnly ?? false, sandboxRequired: m?.sandboxRequired ?? false, sandboxOutsideRefused: m?.sandboxOutsideRefused ?? false, disabledModes: m?.disabledModes ?? [], restrictProviders: m?.restrictProviders ?? false, allowedProviders: m?.allowedProviders ?? [], personalProvidersDisabled: m?.personalProvidersDisabled ?? false, restrictMcpServers: m?.restrictMcpServers ?? false, allowedMcpServers: m?.allowedMcpServers ?? [], localModelsDisabled: m?.localModelsDisabled ?? false, restrictSkills: m?.restrictSkills ?? false, allowedSkills: m?.allowedSkills ?? [], blockedSkills: m?.blockedSkills ?? [], externalSkillSearchDisabled: m?.externalSkillSearchDisabled ?? false, minClientVersion: m?.minClientVersion ?? '', maxClientVersion: m?.maxClientVersion ?? '', releaseChannel: m?.releaseChannel || 'stable', deferBuiltinTools: m?.deferBuiltinTools, pluginUiDisabled: m?.pluginUiDisabled ?? false, pluginUiNetworkDisabled: m?.pluginUiNetworkDisabled ?? false }, compactIdleSessions: p?.compactIdleSessions ?? true, contribution: p?.contribution ?? true, autoCompactPct: p?.autoCompactPct || 95, deferBuiltinTools: p?.deferBuiltinTools ?? true, prMonitorWakesPerHour: p?.prMonitorWakesPerHour || 30, subagentMaxDepth: p?.subagentMaxDepth || 2, subagentMaxRunning: p?.subagentMaxRunning || 8, workflowMaxAgents: p?.workflowMaxAgents || 30, lspEnabled: p?.lspEnabled ?? true, lspDiagnostics: p?.lspDiagnostics ?? true, lspDiagnosticsStartServer: p?.lspDiagnosticsStartServer ?? false, ideDiffs: p?.ideDiffs ?? true, ideReviewAllEdits: p?.ideReviewAllEdits ?? false,
    sandbox: { enabled: b?.enabled ?? true, allowedWritePaths: b?.allowedWritePaths ?? [], allowedHosts: b?.allowedHosts ?? [], allowLocalhost: b?.allowLocalhost ?? true, autoAllowBash: b?.autoAllowBash ?? false, outsideWithoutPrompt: b?.outsideWithoutPrompt ?? false },
    hooksEnabled: p?.hooksEnabled ?? true, schedulesEnabled: p?.schedulesEnabled ?? true, goalMaxTurns: p?.goalMaxTurns || 20, bestOfNParallel: p?.bestOfNParallel ?? 0, bestOfNBudgetUsd: p?.bestOfNBudgetUsd ?? 0,
    modelTuning: { speedTier: p?.modelTuning?.speedTier ?? '', cacheTtl: p?.modelTuning?.cacheTtl ?? '', advisorModel: p?.modelTuning?.advisorModel ?? '' }, imageModel: p?.imageModel ?? '' }
}

const CONFIGURED_HOOK_STATUS: Partial<Record<ConfiguredHook_Status, ConfiguredHookVM['status']>> = {
  [ConfiguredHook_Status.ACTIVE]: 'active',
  [ConfiguredHook_Status.DISABLED]: 'disabled',
  [ConfiguredHook_Status.NEEDS_WORKSPACE_TRUST]: 'needs_workspace_trust',
  [ConfiguredHook_Status.NEEDS_DEVICE_TRUST]: 'needs_device_trust',
  [ConfiguredHook_Status.BLOCKED_BY_POLICY]: 'blocked_by_policy',
  [ConfiguredHook_Status.UNSUPPORTED]: 'unsupported'
}

function computerStatusVM(s: ComputerUseStatus | undefined): ComputerUseStatusVM {
  if (!s) throw new Error('the client returned no status')
  return { enabled: s.enabled, supported: s.supported, platform: s.platform, unavailableReason: s.unavailableReason, permissions: s.permissions.map(permissionVM),
    activeProfileId: s.activeProfileId, profiles: s.profiles.map(profileVM), blockEntries: s.blockEntries.map(e => ({ id: e.id, label: e.label, warning: e.warning })), appPath: s.appPath }
}

export class ConnectTransport extends AgentCommands implements SessionTransport {
  readonly kind = 'connect' as const
  readonly rpc: SessionTransport['rpc']
  private readonly monitor: ReturnType<typeof createServerMonitor>

  monitorServer(report: (offline: boolean) => void) {
    return this.monitor.start(options => this.rpc(DeviceAuthService).getMe({}, options), report)
  }

  private transport: Transport

  private providersApi: ConnectProvidersApi
  private usersApi: ConnectUsersApi
  private enterpriseApi: ConnectEnterpriseApi
  private usageApi: ConnectUsageApi
  private terminalsApi: ConnectTerminalsApi

  constructor(private readonly baseUrl: string, token = '', private readonly cloud?: { instanceId: string, local: SessionTransport }, readonly serverOnly = false) {
    const interceptors: Interceptor[] = token ? [bearer(token)] : []
    const monitor = createServerMonitor()
    interceptors.push(monitor.intercept)
    const transport = createConnectTransport({ baseUrl, interceptors })
    const rpc = createServiceResolver(transport)
    super(rpc(AgentService))
    this.monitor = monitor
    this.rpc = service => (cloud && service.typeName === CloudService.typeName ? cloud.local.rpc : rpc)(service)
    this.transport = transport
    this.providersApi = new ConnectProvidersApi(transport)
    this.usersApi = new ConnectUsersApi(transport)
    this.enterpriseApi = new ConnectEnterpriseApi(transport)
    this.usageApi = new ConnectUsageApi(transport)
    this.terminalsApi = new ConnectTerminalsApi(transport, baseUrl)
    this.sideChatsApi = new ConnectSideChatsApi(transport)
    this.filesApi = new ConnectFilesApi(transport)
    this.speechApi = new ConnectSpeechApi(transport, serverOnly)
    this.limitsApi = new ConnectLimitsApi(transport)
    this.pluginsApi = new ConnectPluginsApi(transport)
    this.libraryApi = new ConnectLibraryApi(transport, baseUrl, serverOnly)
    this.issuesApi = new ConnectIssuesApi(transport, serverOnly)
    this.browserApi = cloud ? cloud.local.browser() : new ConnectBrowserApi(transport, baseUrl)
  }

  private browserApi: ReturnType<SessionTransport['browser']>
  browser() {
    return this.browserApi
  }

  private limitsApi: ConnectLimitsApi
  limits() {
    return this.limitsApi
  }

  inbox(): InboxApi {
    if (this.serverOnly) {
      const remote = this.rpc(InboxService)
      return {
        list: async (group, pageToken = '', pageSize = 50) => {
          const { response } = await remote.listInbox({ request: { group, pageToken, pageSize } })
          if (!response) throw new Error('Missing inbox response')
          return response
        },
        watch: async (h, signal) => {
          try {
            for await (const { response } of remote.watchInbox({}, { signal })) {
              if (response?.event.case === 'change') h.onChange(response.event.value, response.counts)
              else if (response?.event.case === 'resync') h.onResync()
            }
          } catch (err) {
            if (!signal.aborted) throw err
          }
        },
        markRead: async (sessionIds, read) => {
          await remote.markInboxRead({ request: { sessionIds, read } })
        }
      }
    }
    const c = this.client
    return {
      list: async (group, pageToken = '', pageSize = 50) => c.listInbox({ group, pageToken, pageSize }),
      watch: async (h, signal) => {
        try {
          for await (const r of c.watchInbox({}, { signal })) {
            if (r.event.case === 'change') h.onChange(r.event.value, r.counts)
            else if (r.event.case === 'resync') h.onResync()
          }
        } catch (err) {
          if (!signal.aborted) throw err
        }
      },
      markRead: async (sessionIds, read) => {
        await c.markInboxRead({ sessionIds, read })
      }
    }
  }

  projectRuns(): ProjectRunsApi {
    const c = this.client
    return {
      list: async includeRemote => (await c.listProjectRuns({ includeRemote })).runs,
      get: async id => (await c.getProjectRun({ id })).run!,
      create: async req => (await c.createProjectRun(req)).run!,
      control: async (id, action, limits) => (await c.controlProjectRun({ id, action, limits })).run!,
      remove: async (id) => {
        await c.deleteProjectRun({ id })
      }
    }
  }

  providers() {
    return this.providersApi
  }

  enterprise() {
    return this.enterpriseApi
  }

  users() {
    return this.usersApi
  }

  usage() {
    return this.usageApi
  }

  terminals() {
    return this.terminalsApi
  }

  private sideChatsApi: ConnectSideChatsApi
  sideChats() {
    return this.sideChatsApi
  }

  async initialize() {
    return this.client.initialize({ frontend: 'web', frontendVersion: '0.1.0' })
  }

  async listSessions() {
    return (await this.client.listSessions({})).sessions
  }

  async createSession(opts: NewSessionOptions) {
    const res = await this.client.createSession({
      cwd: opts.cwd,
      model: opts.model ?? '',
      effort: opts.effort,
      permissionMode: opts.permissionMode,
      resumeSessionId: opts.resumeSessionId ?? '',
      fork: opts.fork ?? false,
      forkAtCheckpointId: opts.forkAtMessageId ?? '',
      worktree: opts.worktree ? { name: opts.worktree.name ?? '', branch: opts.worktree.branch ?? '', baseRef: opts.worktree.baseRef ?? '', fromPr: opts.worktree.fromPr ?? '' } : undefined,
      engine: opts.engine ?? '',
      acpModeId: opts.acpModeId ?? '',
      acpEffortId: opts.acpEffortId ?? ''
    })
    if (!res.session) throw new Error('the client returned no session')
    if (this.cloud) {
      const { instanceId } = this.cloud
      const binding = await this.rpc(CloudService).bindSession({ sessionId: res.session.id, instanceId })
      if (binding.instanceId !== instanceId) throw new Error('Unexpected cloud session binding')
    }
    return res.session
  }

  subscribe(sessionId: string, afterSeq: number, h: SubscribeHandlers) {
    const abort = new AbortController()
    void (async () => {
      try {
        for await (const res of this.client.subscribe({ sessionId, afterSeq: BigInt(afterSeq), control: true }, { signal: abort.signal })) {
          if (res.event) h.onEvent(res.event)
          else if (res.logId) h.onControl?.({ logId: res.logId, session: res.session })
        }
        h.onEnd?.()
      } catch (err) {
        if (!abort.signal.aborted) h.onError?.(err)
      }
    })()
    return () => abort.abort()
  }

  async sendReaction(sessionId: string, uuid: string, reactionTurn: bigint, reactionEmoji: string, reactionName: string) {
    await this.client.sendUserMessage({ sessionId, uuid, reactionTurn, reactionEmoji, reactionName })
  }

  async sendUserMessage(sessionId: string, uuid: string, text: string, delivery: SendUserMessageRequest_Delivery, attachments?: OutgoingAttachment[]) {
    await this.client.sendUserMessage({ sessionId, uuid, content: messageContent(text, attachments), delivery })
  }

  async removeQueuedMessage(sessionId: string, uuid: string) {
    return (await this.client.removeQueuedMessage({ sessionId, uuid })).removed
  }

  async rewind(sessionId: string, checkpointId: string, mode: RewindRequest_Mode) {
    const res = await this.client.rewind({ sessionId, checkpointId, mode })
    return { restoredPrompt: res.result?.restoredPrompt ?? '', filesRestored: res.result?.filesRestored ?? 0 }
  }

  async updateSession(sessionId: string, patch: SessionPatch) {
    const res = await this.client.updateSession({ sessionId, ...patch })
    if (!res.session) throw new Error('the client returned no session')
    return res.session
  }

  private relayOptions() {
    return { waitForAck: true, idempotencyKey: newUuid(), frontend: 'web' }
  }

  private checkReply(result?: CommandResult) {
    if (result?.ack?.outcome !== CommandAck_Outcome.OK) throw new Error('Remote command not acknowledged')
  }

  override async respondToPermission(...args: Parameters<AgentCommands['respondToPermission']>) {
    if (!this.serverOnly) return super.respondToPermission(...args)
    const [sessionId, requestId, decision, rule, comment] = args
    const { result } = await this.rpc(RelayService).respondToPermission({
      request: { sessionId, requestId, decision, rule, comment }, options: this.relayOptions()
    }, { headers: { 'X-Harness-Frontend': 'web' } })
    this.checkReply(result)
  }

  override async respondToPlan(...args: Parameters<AgentCommands['respondToPlan']>) {
    if (!this.serverOnly) return super.respondToPlan(...args)
    const [sessionId, requestId, decision, feedback] = args
    const { result } = await this.rpc(RelayService).respondToPlan({
      request: { sessionId, requestId, decision, feedback }, options: this.relayOptions()
    }, { headers: { 'X-Harness-Frontend': 'web' } })
    this.checkReply(result)
  }

  async interrupt(sessionId: string) {
    if (this.serverOnly) {
      const { result } = await this.rpc(RelayService).interrupt({
        request: { sessionId }, options: this.relayOptions()
      }, { headers: { 'X-Harness-Frontend': 'web' } })
      this.checkReply(result)
      return { idle: false }
    }
    const res = await this.client.interrupt({ sessionId })
    return { idle: res.idle }
  }

  async answerQuestion(sessionId: string, requestId: string, reply: QuestionReply) {
    if (this.serverOnly) {
      const { result } = await this.rpc(RelayService).answerQuestion({
        request: {
          sessionId, requestId,
          outcome: reply.outcome === 'answered' ? QuestionOutcome.ANSWERED : reply.outcome === 'skipped' ? QuestionOutcome.SKIPPED : QuestionOutcome.MESSAGE,
          answers: reply.outcome === 'answered' ? reply.answers : undefined,
          messageUuids: reply.outcome === 'message' ? reply.messageUuids : undefined
        },
        options: this.relayOptions()
      }, { headers: { 'X-Harness-Frontend': 'web' } })
      return this.checkReply(result)
    }
    switch (reply.outcome) {
      case 'answered':
        await this.client.answerQuestion({ sessionId, requestId, outcome: QuestionOutcome.ANSWERED, answers: reply.answers })
        break
      case 'skipped':
        await this.client.answerQuestion({ sessionId, requestId, outcome: QuestionOutcome.SKIPPED })
        break
      case 'message':
        await this.client.answerQuestion({ sessionId, requestId, outcome: QuestionOutcome.MESSAGE, messageUuids: reply.messageUuids ?? [] })
    }
  }

  async getComputerUseStatus() {
    return computerStatusVM((await this.client.getComputerUseStatus({})).status)
  }

  async requestComputerUsePermission(id: string) {
    return computerStatusVM((await this.client.requestComputerUsePermission({ id })).status)
  }

  async setComputerUseEnabled(enabled: boolean) {
    return computerStatusVM((await this.client.setComputerUseEnabled({ enabled })).status)
  }

  async setComputerUseProfile(activeProfileId: string, custom?: ComputerProfileVM) {
    return computerStatusVM((await this.client.setComputerUseProfile({ activeProfileId, custom: custom && profileMessage(custom) })).status)
  }

  async listComputerUseApps() {
    return (await this.client.listComputerUseApps({})).apps.map(a => ({ id: a.id, name: a.name, tier: tierName(a.tier) }))
  }

  async listDemoRecordingApps() {
    const r = await this.client.listDemoRecordingApps({})
    return { apps: r.apps.map(a => ({ id: a.id, name: a.name, tier: tierName(a.tier), note: a.tierNote })), unavailable: r.unavailableReason }
  }

  async respondToDemoSkillReview(sessionId: string, requestId: string, a: { save: boolean, content: string, scope: 'project' | 'personal', note: string }) {
    await this.client.respondToDemoSkillReview({ sessionId, requestId, save: a.save, content: a.content, scope: a.scope, note: a.note })
  }

  async listSimulators() {
    const r = await this.client.listSimulators({})
    return { devices: r.devices.map(d => ({ udid: d.udid, name: d.name, state: d.state, runtimeName: d.runtimeName })), unavailable: r.unavailableReason }
  }

  // Each frame is a blob URL; the caller revokes the one it no longer shows.
  async watchSimulator(udid: string, onFrame: (f: SimulatorFrameVM) => void, signal: AbortSignal) {
    try {
      for await (const f of this.client.watchSimulator({ udid }, { signal })) {
        onFrame({ url: URL.createObjectURL(new Blob([f.jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })), width: f.width, height: f.height })
      }
    } catch (e) {
      if (!signal.aborted) throw e
    }
  }

  async simulatorInput(udid: string, input: SimulatorInputVM) {
    switch (input.kind) {
      case 'tap':
        await this.client.simulatorInput({ udid, input: { case: 'tap', value: { x: input.x, y: input.y, durationMs: input.durationMs ?? 0 } } })
        break
      case 'swipe':
        await this.client.simulatorInput({ udid, input: { case: 'swipe', value: { fromX: input.fromX, fromY: input.fromY, toX: input.toX, toY: input.toY, durationMs: input.durationMs ?? 0 } } })
        break
      case 'text':
        await this.client.simulatorInput({ udid, input: { case: 'text', value: input.text } })
        break
      case 'keys':
        await this.client.simulatorInput({ udid, input: { case: 'keys', value: input.keys } })
        break
      case 'button':
        await this.client.simulatorInput({ udid, input: { case: 'button', value: input.button } })
        break
    }
  }

  async resolveSessionProposal(sessionId: string, proposalId: string, action: 'start' | 'dismiss') {
    await this.client.resolveSessionProposal({ sessionId, proposalId, action: action === 'start' ? ResolveSessionProposalRequest_Action.START : ResolveSessionProposalRequest_Action.DISMISS })
  }

  async draftPullRequest(sessionId: string, baseBranch = '') {
    const d = await this.client.draftPullRequest({ sessionId, baseBranch })
    return { title: d.title, body: d.body, headBranch: d.headBranch, baseBranch: d.baseBranch, repositoryKey: d.repositoryKey, commits: d.commits, diffStat: d.diffStat, dirty: d.dirty, needsPush: d.needsPush, drafted: d.drafted, note: d.note, provider: d.provider }
  }

  async createPullRequest(sessionId: string, input: PullRequestInput) {
    const r = await this.client.createPullRequest({ sessionId, ...input })
    return { url: r.url, number: r.number, title: r.title, existed: r.existed, pushed: r.pushed }
  }

  async runDoctor(o?: { skipMcp?: boolean }) {
    return doctorReport(await this.client.runDoctor({ skipMcp: o?.skipMcp ?? false }))
  }

  async getDeviceSettings(): Promise<DeviceSettings> {
    const res = await this.client.getDeviceSettings({})
    return { allowRemoteStarts: false, theme: res.settings?.theme ?? '', notifications: res.settings?.notifications ?? true, imageModel: res.settings?.imageModel ?? '' }
  }

  async updateDeviceSettings(patch: Partial<DeviceSettings>): Promise<DeviceSettings> {
    const res = await this.client.updateDeviceSettings({ theme: patch.theme, notifications: patch.notifications, imageModel: patch.imageModel })
    return { allowRemoteStarts: false, theme: res.settings?.theme ?? '', notifications: res.settings?.notifications ?? true, imageModel: res.settings?.imageModel ?? '' }
  }

  async setSessionRelay(sessionId: string, enabled: boolean) {
    const res = await this.client.setSessionRelay({ sessionId, enabled })
    if (!res.session) throw new Error('the client returned no session')
    return res.session
  }

  async suggestNextPrompt(sessionId: string) {
    return (await this.client.suggestNextPrompt({ sessionId })).suggestion
  }

  async getContextUsage(sessionId: string) {
    const res = await this.client.getContextUsage({ sessionId })
    if (!res.usage) throw new Error('the client returned no context usage')
    return contextUsageFromProto(res.usage)
  }

  async getUserPreferences(): Promise<UserPreferences> {
    const res = await this.client.getUserPreferences({})
    return preferencesVM(res.preferences)
  }

  async getSandboxStatus(): Promise<SandboxStatus> {
    const res = await this.client.getSandboxStatus({})
    return { platform: res.platform, supported: res.supported, reason: res.reason, requiredByPolicy: res.requiredByPolicy, outsideRefusedByPolicy: res.outsideRefusedByPolicy, builtinHosts: res.builtinHosts }
  }

  async listHooks(o: { sessionId?: string, cwd?: string }): Promise<ConfiguredHookVM[]> {
    const res = await this.client.listHooks({ sessionId: o.sessionId ?? '', cwd: o.cwd ?? '' })
    return res.hooks.map(h => ({ event: h.event, matcher: h.matcher, handlerType: h.handlerType, command: h.command, timeoutSeconds: h.timeoutSeconds, async: h.async,
      source: h.source, sourcePath: h.sourcePath, status: CONFIGURED_HOOK_STATUS[h.status] ?? 'unsupported', reason: h.reason, trustHash: h.trustHash }))
  }

  async updateUserPreferences(patch: Partial<UserPreferences>): Promise<UserPreferences> {
    const res = await this.client.updateUserPreferences({ autoMemoryEnabled: patch.autoMemoryEnabled, compactIdleSessions: patch.compactIdleSessions, contribution: patch.contribution, autoCompactPct: patch.autoCompactPct, deferBuiltinTools: patch.deferBuiltinTools, prMonitorWakesPerHour: patch.prMonitorWakesPerHour, subagentMaxDepth: patch.subagentMaxDepth, subagentMaxRunning: patch.subagentMaxRunning, workflowMaxAgents: patch.workflowMaxAgents, lspEnabled: patch.lspEnabled, lspDiagnostics: patch.lspDiagnostics, lspDiagnosticsStartServer: patch.lspDiagnosticsStartServer, ideDiffs: patch.ideDiffs, ideReviewAllEdits: patch.ideReviewAllEdits, sandbox: patch.sandbox, hooksEnabled: patch.hooksEnabled, schedulesEnabled: patch.schedulesEnabled, goalMaxTurns: patch.goalMaxTurns, bestOfNParallel: patch.bestOfNParallel, bestOfNBudgetUsd: patch.bestOfNBudgetUsd, modelTuning: patch.modelTuning && { speedTier: patch.modelTuning.speedTier, cacheTtl: patch.modelTuning.cacheTtl, advisorModel: patch.modelTuning.advisorModel }, imageModel: patch.imageModel })
    return preferencesVM(res.preferences)
  }

  async listSlashCommands(target: SlashTarget): Promise<SlashCatalog> {
    return this.client.listSlashCommands(target)
  }

  async getDiagnostics() {
    const res = await this.client.getDiagnostics({})
    return { text: res.text, logsDir: res.logsDir }
  }

  async setSkillEnabled(name: string, enabled: boolean) {
    await this.client.updateUserPreferences({ skillSwitch: { name, enabled } })
  }

  async listTasks(sessionId: string) {
    return (await this.client.listTasks({ sessionId })).tasks
  }

  async subagentTranscript(sessionId: string, agentId: string) {
    return (await this.client.getSubagentTranscript({ sessionId, agentId })).items
  }

  async backgroundToolCall(sessionId: string, toolUseId: string, reason: 'user' | 'queued_message') {
    return (await this.client.backgroundToolCall({ sessionId, toolUseId, reason: backgroundReasonPb(reason) })).backgrounded
  }

  async runShellCommand(sessionId: string, uuid: string, command: string) {
    return (await this.client.runShellCommand({ sessionId, uuid, command })).commandId
  }

  async listModels(initial?: InitializeResponse): Promise<ModelInfo[]> {
    const init = initial ?? await this.initialize()
    // An older client sends ids only.
    if (!init.models.length) return init.modelIds.map(id => ({ id, provider: '', contextWindow: 0, price: '' }))
    return init.models.map(m => ({
      id: m.id,
      provider: m.provider,
      providerName: m.providerName,
      displayId: m.displayId,
      displayName: m.displayName,
      contextWindow: Number(m.contextWindow),
      price: formatModelPrice(m.inputPrice, m.outputPrice),
      efforts: m.efforts.map(e => EFFORT_NAME[e]).filter((e): e is EffortName => !!e),
      defaultEffort: EFFORT_NAME[m.defaultEffort],
      speedTiers: m.speedTiers,
      cacheTtls: m.cacheTtls,
      thinking: m.thinking,
      ...(m.local ? { local: true, price: '' } : {})
    }))
  }

  private filesApi!: ConnectFilesApi
  files() {
    return this.filesApi
  }

  async sessionDiff(sessionId: string, opts: { ifNoneMatch?: string, base?: DiffBaseChoice } = {}) {
    return sessionDiffView(await this.client.getSessionDiff({ sessionId, ifNoneMatch: opts.ifNoneMatch ?? '', base: diffBaseMessage(opts.base) }))
  }

  async sessionFileDiff(sessionId: string, path: string, base?: DiffBaseChoice) {
    const r = await this.client.getSessionFileDiff({ sessionId, path, base: diffBaseMessage(base) })
    if (!r.file) throw new Error(`[not_found] ${path}`)
    return sessionFileDiffView(r.file)
  }

  async listDiffBases(sessionId: string) {
    return diffBasesView(await this.client.listDiffBases({ sessionId }))
  }

  async createObjectTicket() {
    const r = await this.client.createObjectTicket({})
    return { available: r.available, ticket: r.ticket, expiresAt: r.expiresAt, baseUrl: this.baseUrl }
  }

  async readSentFile(sessionId: string, path: string) {
    const r = await this.client.readSentFile({ sessionId, path })
    return { bytes: r.content as Uint8Array<ArrayBuffer>, mime: r.mime, sha256: r.sha256 }
  }

  private speechApi!: ConnectSpeechApi
  speech() {
    return this.speechApi
  }

  private claudeImportApi?: ConnectClaudeImportApi
  claudeImport() {
    return (this.claudeImportApi ??= new ConnectClaudeImportApi(this.transport))
  }

  private projectImportApi?: ConnectProjectImportApi
  projectImport() {
    return (this.projectImportApi ??= new ConnectProjectImportApi(this.transport))
  }

  private importSourcesApi?: ConnectImportSourcesApi
  importSources() {
    return (this.importSourcesApi ??= new ConnectImportSourcesApi(this.transport))
  }

  private localModelsApi?: ConnectLocalModelsApi
  localModels() {
    return (this.localModelsApi ??= new ConnectLocalModelsApi(this.transport))
  }

  private pluginsApi!: ConnectPluginsApi
  plugins() {
    return this.pluginsApi
  }

  private libraryApi!: ConnectLibraryApi
  private issuesApi!: ConnectIssuesApi

  issues() {
    return this.issuesApi
  }

  library() {
    return this.libraryApi
  }
}

/** Adds the client's bearer token to every request (unary and streaming). */
export function bearer(token: string): Interceptor {
  return next => (req) => {
    req.header.set('Authorization', `Bearer ${token}`)
    return next(req)
  }
}

// The store keeps the transport instance across hot updates, so a changed transport would keep running the
// old code (missing methods). Reload the page instead of hot-swapping this module.
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload())

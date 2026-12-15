// SessionTransport: everything the UI needs from a harness client (harness.agent.v1.AgentService).
// Two implementations: MockTransport (scripted events, the default) and ConnectTransport (connect-web).

import type { HostsApi } from '~/lib/hosts/types'
import type { DoctorReport } from '~/lib/doctor'
import type { SshApi } from '~/lib/ssh'
import type { VcsApi } from '~/lib/vcs/types'
import type { RemoteApi } from '~/lib/remote/types'
import type { OutgoingAttachment } from '~/lib/session/attachments'
import type { ObjectTicket } from '~/lib/session/objects'
import type { ComputerPermissionVM, ComputerProfileVM, ComputerTierName, EffortName, QuestionReply } from '~/lib/session/types'
import type {
  InitializeResponse,
  ListBranchesResponse,
  ListDirectoryResponse,
  RecentFolder,
  PermissionMode,
  RespondToPermissionRequest_Decision,
  RespondToPlanRequest_Decision,
  RewindRequest_Mode,
  SendUserMessageRequest_Delivery,
  SessionEvent,
  SessionInfo,
  BackgroundTask
} from '~/gen/harness/agent/v1/agent_pb'
import type { Effort } from '~/gen/harness/llm/v1/content_pb'
import type { SubagentTranscriptItem } from '~/gen/harness/agent/v1/subagents_pb'
import type { ProvidersApi } from '~/lib/providers/types'
import type { ImagesApi } from '~/lib/images/types'
import type { UsersApi } from '~/lib/users/types'
import type { EnterpriseApi } from '~/lib/enterprise/types'
import type { AccountApi } from '~/lib/account/types'
import type { UsageApi } from '~/lib/usage/types'
import type { TerminalsApi } from '~/lib/terminal/types'
import type { SideChatsApi } from '~/lib/sidechat/types'
import type { EnvironmentApi } from '~/lib/environment/types'
import type { ContextUsageVM } from '~/lib/session/context'
import type { FilesApi } from '~/lib/files/types'
import type { DiffBaseChoice, DiffBases, SessionDiff, SessionFileDiff } from '~/lib/files/sessionDiff'
import type { SpeechApi } from '~/lib/speech/types'
import type { LocalModelsApi } from './localModels'
import type { ClaudeImportApi } from '~/lib/import/claudeCode'
import type { ProjectImportApi } from '~/lib/import/project'
import type { ImportSourcesApi } from '~/lib/import/sources'
import type { LimitsApi } from '~/lib/limits/types'
import type { AcpApi } from '~/lib/acp/types'
import type { McpApi } from '~/lib/mcp/types'
import type { PluginsApi } from '~/lib/plugins/types'
import type { ExtensionsApi } from '~/lib/extensions/types'
import type { LibraryApi } from '~/lib/library/types'
import type { IssuesApi } from '~/lib/issues/types'
import type { BrowserApi } from '~/lib/browser/types'
import type { SlashCatalog, SlashTarget } from '~/lib/session/slashCommands'
import type { SchedulesApi } from '~/lib/schedule/types'
import type { InboxApi, ProjectRunsApi } from '~/lib/inbox/types'

// Computer use on this device (GetComputerUseStatus).
export interface ComputerUseStatusVM {
  enabled: boolean
  supported: boolean
  platform: string
  unavailableReason: string
  permissions: ComputerPermissionVM[]
  activeProfileId: string
  profiles: ComputerProfileVM[]
  blockEntries: { id: string, label: string, warning: string }[]
  // The .app the permissions belong to, to drag into System Settings' list; '' when a terminal started the client.
  appPath: string
}

// An app a demo recording can watch (ListDemoRecordingApps): its tier in the active profile; blocked ones cannot be picked.
export interface DemoRecordingAppVM {
  id: string
  name: string
  tier: ComputerTierName
  note: string
}

// A simulator of this Mac (ListSimulators).
export interface SimulatorDeviceVM {
  udid: string
  name: string
  // "Booted", "Shutdown", "Booting"...
  state: string
  runtimeName: string
}

// A frame of a booted simulator (WatchSimulator), in device pixels.
export interface SimulatorFrameVM {
  url: string
  width: number
  height: number
}

// What the Simulator pane sends to a device: points are fractions of the screen.
export type SimulatorInputVM
  = | { kind: 'tap', x: number, y: number, durationMs?: number }
    | { kind: 'swipe', fromX: number, fromY: number, toX: number, toY: number, durationMs?: number }
    | { kind: 'text', text: string }
    | { kind: 'keys', keys: string }
    | { kind: 'button', button: string }

// An app of this machine for the profile editor (ListComputerUseApps).
export interface ComputerUseAppVM {
  id: string
  name: string
  tier: ComputerTierName
}

export interface ModelInfo {
  id: string
  // Human name from the catalog; empty when the server has none (the id is shown then).
  displayName?: string
  provider: string
  // For showing: the provider's name, and the id as a person reads it (`id` is what requests send).
  providerName?: string
  displayId?: string
  contextWindow: number
  // e.g. "$0.60/M"; empty when unknown.
  price: string
  offline?: boolean
  // Effort levels the model supports, lowest first; empty when it has none.
  efforts?: EffortName[]
  // The level recommended for a new session, one of `efforts`.
  defaultEffort?: EffortName
  // Speed tiers and prompt cache lifetimes the provider has for it.
  speedTiers?: string[]
  cacheTtls?: string[]
  thinking?: boolean
  // A model of a local provider on the client's machine (id "local:<provider>/<name>"): free, per device.
  local?: boolean
}

// What a new session starts with (the new-session screen's chips).
export interface NewSessionOptions {
  cwd: string
  model?: string
  effort?: Effort
  permissionMode?: PermissionMode
  // Resume this closed session (from its transcript) instead of starting a new one.
  resumeSessionId?: string
  // With resumeSessionId: start a new session from a copy of that transcript.
  fork?: boolean
  // With fork: copy only the conversation before this user message (UserMessage.uuid, a checkpoint id).
  forkAtMessageId?: string
  // Run in a new git worktree of the repository containing cwd.
  worktree?: { name?: string, branch?: string, baseRef?: string, fromPr?: string }
  // The session engine: omitted or 'harness' for the harness agent loop, 'acp:<agent id>' for an installed ACP agent
  // (AcpAgent.engine). A resume keeps the session's recorded engine. On an agent, `model` is one of AcpAgent.models.
  engine?: string
  // On an agent: the mode to start in (AcpAgent.modes).
  acpModeId?: string
  // On an agent: its effort to start on, an id of AcpAgent.efforts (omitted: the agent's default).
  acpEffortId?: string
}

// Per-user preferences the client honours for every session (stored in the user's synced settings).
// What the organization's managed policy imposes, as the client merged it. Read only.
export interface ManagedPolicyView {
  active: boolean
  allowRules: string[]
  askRules: string[]
  denyRules: string[]
  managedRulesOnly: boolean
  sandboxRequired: boolean
  sandboxOutsideRefused: boolean
  disabledModes: string[]
  restrictProviders: boolean
  allowedProviders: string[]
  personalProvidersDisabled: boolean
  restrictMcpServers: boolean
  allowedMcpServers: string[]
  localModelsDisabled: boolean
  restrictSkills: boolean
  allowedSkills: string[]
  blockedSkills: string[]
  externalSkillSearchDisabled: boolean
  // Built-in tool deferral forced on or off; undefined: the user chooses.
  deferBuiltinTools?: boolean
  // Plugins' panes and status-bar items are off; plugin panes reach no network.
  pluginUiDisabled: boolean
  pluginUiNetworkDisabled: boolean
  // Chat apps start no sessions, and no session starts through the relay (phone, chat apps).
  chatAppsDisabled: boolean
  remoteStartsDisabled: boolean
  // The client versions allowed (X.Y.Z); '' is no bound.
  minClientVersion: string
  maxClientVersion: string
  // stable (default) or prerelease for desktop and harness-client updates.
  releaseChannel: string
}

export interface UserPreferences {
  // The agent keeps memory files per project, and new sessions load their index (Settings > Memory).
  autoMemoryEnabled: boolean
  // Set by the client from the policy documents; nothing here changes it.
  managedPolicy?: ManagedPolicyView
  // Compact sessions idle for 30 minutes whose context is above half the window, in the background.
  compactIdleSessions: boolean
  // Add generated model/product and GitHub co-author attribution to commits. Default true.
  contribution: boolean
  // Automatic compaction threshold as a percentage of the model's context window (25, 50, 75 or 95; default 95).
  autoCompactPct: number
  // Rarely used built-in tools are listed by name and loaded on demand (settings key deferBuiltinTools); new sessions
  // follow it. What the managed policy forces, when it does.
  deferBuiltinTools: boolean
  // How many times per hour a watched pull request may wake a session (1 to 240; the client validates).
  prMonitorWakesPerHour: number
  // How deep subagents nest (1 to 5) and how many of a session run at once (1 to 32); read when an agent starts.
  subagentMaxDepth: number
  subagentMaxRunning: number
  // The hard cap on agent() calls in one run of the Workflow tool (1 to 200); read when a run starts.
  workflowMaxAgents: number
  // Language servers (Settings > Sessions): the LSP tool and the errors reported after edits.
  lspEnabled: boolean
  lspDiagnostics: boolean
  lspDiagnosticsStartServer: boolean
  // An attached editor (Settings > Sessions): prompts open its diff; every edit waits for that diff.
  ideDiffs: boolean
  ideReviewAllEdits: boolean
  // The OS sandbox of the model's commands (settings key sandbox); applies from the next command. An update replaces it whole.
  sandbox: SandboxPreferences
  // Run the hooks of settings files (settings key disableAllHooks, inverted); reaches running sessions from their next hook.
  hooksEnabled: boolean
  // Schedules of this machine run on their own (settings key schedulesEnabled); Run now works either way.
  schedulesEnabled: boolean
  // How many turns /goal may take when it names no cap (1 to 200).
  goalMaxTurns: number
  // Best of N: attempts of a group that work at once (1 to 5; 0 when never set: all) and what one may spend (USD, 0: no limit).
  bestOfNParallel: number
  bestOfNBudgetUsd: number
  // How requests use the models; sessions opened from then on follow it. An update replaces it whole.
  modelTuning: ModelTuningPreferences
  // The image model of the ImageGenerate tool on every device ('' the server default); Settings > Images.
  imageModel: string
  // Where sessions a chat app starts run (synced; the server reads it). Empty fields: the server picks.
  chatDefaults: ChatDefaults
}

export interface ChatDefaults {
  deviceId: string
  folder: string
  mode: string
  // An always-on host (its id) instead of a machine, and the repository it checks out (host/owner/name).
  agentHostId?: string
  repositoryKey?: string
}

export interface ModelTuningPreferences {
  // '', 'standard', 'fast' or 'flex'; a model without the tier runs as usual.
  speedTier: string
  // '', '5m', '1h' or '24h'; a model without the lifetime uses its own.
  cacheTtl: string
  // The model behind the Advisor tool; '': sessions have no such tool.
  advisorModel: string
}

// A hook as configured (ListHooks): read-only, edited in settings files.
export interface ConfiguredHookVM {
  event: string
  matcher: string
  handlerType: string
  command: string
  timeoutSeconds: number
  async: boolean
  source: string
  sourcePath: string
  status: 'active' | 'disabled' | 'needs_workspace_trust' | 'needs_device_trust' | 'blocked_by_policy' | 'unsupported'
  reason: string
  trustHash: string
}

export interface SandboxPreferences {
  enabled: boolean
  // Absolute, or starting with ~/; added to the working directories and toolchain caches. Protected paths win over them.
  allowedWritePaths: string[]
  // example.com, *.example.com, either with :port; added to the built-in hosts.
  allowedHosts: string[]
  allowLocalhost: boolean
  autoAllowBash: boolean
  outsideWithoutPrompt: boolean
}

// What this machine can do about the sandbox, which is not the user's choice.
export interface SandboxStatus {
  platform: string
  // False on a platform without a driver yet: unavailable, not off.
  supported: boolean
  reason: string
  requiredByPolicy: boolean
  outsideRefusedByPolicy: boolean
  builtinHosts: string[]
}

// Preferences of this device, kept by the client on this machine and never synced.
export interface DeviceSettings {
  // 'system', 'light' or 'dark'; empty until something chose on this device.
  theme: string
  notifications: boolean
  // This machine takes sessions started from the phone or a chat app, in its recent folders. Off by default.
  allowRemoteStarts: boolean
  // The device-local image model ("local:<provider>/<model>", '' none); never synced. It wins over imageModel here.
  imageModel: string
}

// Per-user session state kept on the harness server; unset fields stay as they are.
export interface SessionPatch {
  pinned?: boolean
  unread?: boolean
  // true also stops the session on the client.
  archived?: boolean
  // A rename; it wins over the AI title.
  title?: string
  // Clears the parent: a sub-session (fork) becomes a top-level session.
  detachFromParent?: boolean
}

// A control message of the stream (no event): the event log id, plus the session as it is now on the one sent
// right after the replay. Heartbeats carry the log id only.
export interface StreamControl {
  logId: string
  session?: SessionInfo
}

export interface SubscribeHandlers {
  onEvent: (event: SessionEvent) => void
  // Control messages; a transport (or client) without them never calls it.
  onControl?: (control: StreamControl) => void
  onError?: (err: unknown) => void
  onEnd?: () => void
}

export interface PullRequestDraft {
  title: string
  body: string
  headBranch: string
  baseBranch: string
  repositoryKey: string
  commits: number
  diffStat: string
  dirty: boolean
  needsPush: boolean
  drafted: boolean
  note: string
  // "server", "gh" or "glab"; empty when nothing can open it (note says what to do).
  provider: string
}

export interface PullRequestInput {
  title: string
  body: string
  baseBranch: string
  draft: boolean
  monitor: boolean
}

export interface CreatedPullRequest {
  url: string
  number: number
  title: string
  existed: boolean
  pushed: boolean
}

export interface SessionTransport {
  readonly kind: 'mock' | 'connect'

  initialize(): Promise<InitializeResponse>
  // Sessions of the client, archived ones left out.
  listSessions(): Promise<SessionInfo[]>
  // Starts a session on the client's machine (model: the client's default when empty).
  createSession(opts: NewSessionOptions): Promise<SessionInfo>
  // New-session pickers: recent folders, a directory browser and the branches of a repository.
  listRecentFolders(): Promise<RecentFolder[]>
  listDirectory(path: string): Promise<ListDirectoryResponse>
  listBranches(cwd: string): Promise<ListBranchesResponse>
  // Replays events after `afterSeq`, then streams live ones. Returns an unsubscribe function.
  subscribe(sessionId: string, afterSeq: number, handlers: SubscribeHandlers): () => void

  sendUserMessage(sessionId: string, uuid: string, text: string, delivery: SendUserMessageRequest_Delivery, attachments?: OutgoingAttachment[]): Promise<void>
  // Takes back a message still in the client's queue; false when it was already injected into the turn.
  removeQueuedMessage(sessionId: string, uuid: string): Promise<boolean>
  // Restores code and/or conversation to the checkpoint of a user message (the session must be idle); the
  // message's text comes back to put in the composer.
  rewind(sessionId: string, checkpointId: string, mode: RewindRequest_Mode): Promise<{ restoredPrompt: string, filesRestored: number }>
  // idle: no turn was running, so nothing was interrupted (an older client always says false).
  interrupt(sessionId: string): Promise<{ idle: boolean }>
  // Stops a live session on the client (its transcript stays, so it can be resumed).
  closeSession?(sessionId: string): Promise<void>
  // Pin, mark unread, archive or rename; returns the session as it is now.
  updateSession(sessionId: string, patch: SessionPatch): Promise<SessionInfo>
  // Deletes the session for good: stops it, removes its transcript and the server copy.
  deleteSession(sessionId: string): Promise<void>
  respondToPermission(sessionId: string, requestId: string, decision: RespondToPermissionRequest_Decision, rule?: string, comment?: string): Promise<void>
  answerQuestion(sessionId: string, requestId: string, reply: QuestionReply): Promise<void>
  // Computer use (device-local). The status is only read, which never makes the system prompt.
  getComputerUseStatus(): Promise<ComputerUseStatusVM>
  setComputerUseEnabled(enabled: boolean): Promise<ComputerUseStatusVM>
  // Asks the OS for a permission, which puts the app in its list in System Settings. On the user's click only.
  requestComputerUsePermission(id: string): Promise<ComputerUseStatusVM>
  // Picks the security profile; with `custom`, replaces the custom profile too.
  setComputerUseProfile(activeProfileId: string, custom?: ComputerProfileVM): Promise<ComputerUseStatusVM>
  listComputerUseApps(): Promise<ComputerUseAppVM[]>
  respondToComputerAccess(sessionId: string, requestId: string, approvedAppIds: string[]): Promise<void>
  stopComputerUse(sessionId: string): Promise<void>
  // Recording a demo into a skill (device-local, only from this machine). `unavailable` says why none can start now.
  listDemoRecordingApps?(): Promise<{ apps: DemoRecordingAppVM[], unavailable: string }>
  startDemoRecording?(sessionId: string, appIds: string[]): Promise<void>
  // Stops the session's recording; discarded, it is deleted and the agent is not told.
  stopDemoRecording?(sessionId: string, discard: boolean): Promise<void>
  respondToDemoSkillReview?(sessionId: string, requestId: string, answer: { save: boolean, content: string, scope: 'project' | 'personal', note: string }): Promise<void>
  // The iOS Simulators of this Mac (device-local). `unavailable` says why there are none (no Xcode, not a Mac).
  listSimulators?(): Promise<{ devices: SimulatorDeviceVM[], unavailable: string }>
  bootSimulator?(udid: string): Promise<void>
  shutdownSimulator?(udid: string): Promise<void>
  // Streams frames until `signal` aborts; resolves when the stream ends.
  watchSimulator?(udid: string, onFrame: (f: SimulatorFrameVM) => void, signal: AbortSignal): Promise<void>
  simulatorInput?(udid: string, input: SimulatorInputVM): Promise<void>
  respondToPlan(sessionId: string, requestId: string, decision: RespondToPlanRequest_Decision, feedback?: string): Promise<void>

  // engine: the engine the picked model belongs to; omitted means the session's own. The client refuses any other.
  setModel(sessionId: string, model: string, engine?: string): Promise<void>
  // On a session on an ACP agent `levelId` is one of AcpSessionState.efforts, and `effort` says nothing.
  setEffort(sessionId: string, effort: Effort, levelId?: string): Promise<void>
  setPermissionMode(sessionId: string, mode: PermissionMode): Promise<void>
  // Turns remote control (mirroring to the harness server) on or off for an open local session; returns the
  // session as it is now (relayEnabled). Refused when remote control is not available.
  setSessionRelay(sessionId: string, enabled: boolean): Promise<SessionInfo>
  // "Continue when limits return": when the limit resets and the last turn was cut off by it, the client continues the
  // work by itself. Off by default; held messages go out at the reset either way.
  setAutoContinue(sessionId: string, enabled: boolean): Promise<void>
  // The user's click on a proposal's card; a SessionProposal event follows.
  resolveSessionProposal(sessionId: string, proposalId: string, action: 'start' | 'dismiss'): Promise<void>
  // The auto-fix switch: the client watches the session's pull request and wakes the session.
  setPrMonitor(sessionId: string, enabled: boolean): Promise<void>
  // The Create PR button: the client reads the branch and has the agent draft the text, then pushes and opens the PR.
  draftPullRequest(sessionId: string, baseBranch?: string): Promise<PullRequestDraft>
  createPullRequest(sessionId: string, input: PullRequestInput): Promise<CreatedPullRequest>

  suggestFiles(sessionId: string, query: string, limit: number): Promise<string[]>
  // A short next-prompt suggestion from the small-slot model; empty when there is no useful next step.
  suggestNextPrompt(sessionId: string): Promise<string>
  compact(sessionId: string, instructions?: string): Promise<void>
  // What fills the session's context window, by category (local sessions only).
  getContextUsage(sessionId: string): Promise<ContextUsageVM>
  listTasks(sessionId: string): Promise<BackgroundTask[]>
  stopTask(sessionId: string, taskId: string): Promise<void>
  stopSubagent(sessionId: string, agentId: string): Promise<void>
  stopWorkflow(sessionId: string, workflowId: string): Promise<void>
  subagentTranscript(sessionId: string, agentId: string): Promise<SubagentTranscriptItem[]>
  // Moves the running foreground Bash command of a tool call to the background without stopping it (the "Run in
  // background" button: reason 'user'; delivering a queued message now: 'queued_message'). The call then
  // finishes with ToolCallFinished.background and a TaskStarted follows. false: that call runs no foreground
  // command (anymore).
  backgroundToolCall(sessionId: string, toolUseId: string, reason: 'user' | 'queued_message'): Promise<boolean>
  // The composer's shell mode: the client runs the command in the session's shell (no model, no prompt) and
  // streams UserShellStarted / Output / Finished; the model sees the result on its next request. `uuid`
  // deduplicates and becomes the command id. Remote sessions refuse it.
  runShellCommand(sessionId: string, uuid: string, command: string): Promise<string>
  stopShellCommand(sessionId: string, commandId: string): Promise<void>
  // Answers a suggested worktree setup: accept writes .harness/worktree.json and runs it, dismiss stops offering it
  // for the repository on this device.
  answerWorktreeSetup(sessionId: string, setupId: string, accept: boolean): Promise<void>

  // Not part of AgentService yet: the model catalog (provider, context, price) comes from the server in M1+.
  // Connect falls back to InitializeResponse.model_ids.
  listModels(initial?: InitializeResponse): Promise<ModelInfo[]>

  // Per-user preferences; an update changes only the fields it sets and returns them all.
  getUserPreferences(): Promise<UserPreferences>
  updateUserPreferences(patch: Partial<UserPreferences>): Promise<UserPreferences>
  // Everything runnable from the composer, with its details, as the client resolves it (ListSlashCommands).
  listSlashCommands(target: SlashTarget): Promise<SlashCatalog>
  // A plain-text report of the client for a bug report, and the folder of its logs (GetDiagnostics).
  getDiagnostics(): Promise<{ text: string, logsDir: string }>
  // One switch of the Extensions screen (a preference, synced).
  setSkillEnabled(name: string, enabled: boolean): Promise<void>
  getSandboxStatus(): Promise<SandboxStatus>
  // The hooks of an open session as it runs them, or of a folder, or (neither) those that do not depend on a folder.
  listHooks(o: { sessionId?: string, cwd?: string }): Promise<ConfiguredHookVM[]>
  // Trusts on this machine hooks the server delivered (device-local, never synced); applies from the next session.
  setHooksTrust(hash: string, trusted: boolean): Promise<void>

  // The checks of `harness-client doctor` on the machine of this client (Settings > About). skipMcp: don't start MCP
  // servers, which takes the longest.
  runDoctor(o?: { skipMcp?: boolean }): Promise<DoctorReport>
  // This device's preferences; an update changes only the fields it sets and returns them all.
  getDeviceSettings(): Promise<DeviceSettings>
  updateDeviceSettings(patch: Partial<DeviceSettings>): Promise<DeviceSettings>
  // "Keep computer awake" for a session; SessionInfo.keep_awake reports it.
  setKeepAwake(sessionId: string, enabled: boolean): Promise<void>

  // Scheduled tasks (the Scheduled screen).
  schedules(): SchedulesApi

  // The inbox across machines and the project runs (the Inbox and Projects screens, docs/design/coordinator.md).
  inbox(): InboxApi
  projectRuns(): ProjectRunsApi

  // LLM providers and the auto-mode classifier for the settings screens (harness.llm.v1.ProviderService,
  // forwarded to the server by the client).
  providers(): ProvidersApi
  // Settings > Images: image models, their allowlist and price, and the server default (harness.llm.v1.ImageService).
  images(): ImagesApi

  // User administration and LDAP for admins (harness.auth.v1.AdminService, forwarded to the server by the client).
  users(): UsersApi
  // Settings > Code hosts.
  vcs(): VcsApi
  // Start on a machine (phone), Settings > Remote and Chat apps.
  remote(): RemoteApi
  enterprise(): EnterpriseApi
  hosts(): HostsApi

  // The signed-in user's own profile, avatar, password and devices (harness.auth.v1.DeviceAuthService account
  // methods, forwarded to the server by the client).
  account(): AccountApi

  // LLM usage reports for the Usage tab (harness.llm.v1.UsageService, forwarded to the server by the client).
  usage(): UsageApi

  // Shells in a PTY on the client's machine for the terminal pane (create / list / kill, and the interactive
  // TerminalConnection over the client's terminal WebSocket).
  terminals(): TerminalsApi

  // Side chats next to a session: read-only conversations that see the main session but never change it
  // (list / create / ask with streamed answers / stop), stored by the client next to the transcript.
  sideChats(): SideChatsApi

  // Session environments, folder facts and folder changes (AgentService GetEnvironment and friends). The web
  // link of a session is sessionWebUrl(initialize().webUrl, id) from ~/lib/environment/types.
  environment(): EnvironmentApi

  // The files pane: a session's working directories, listings with git status, file contents within limits
  // (AgentService ListFileRoots / ListFiles / ReadFile / GetGitStatus, ~/lib/files).
  files(): FilesApi

  // The session's changes as they are on disk, shell commands' edits included (AgentService GetSessionDiff,
  // ~/lib/files/sessionDiff). Fails for a session of another machine. With ifNoneMatch, an unchanged state comes
  // back as notModified. base picks what it compares with, for this answer alone (unset: 'all'). A large answer has
  // no hunks; refreshAfterMs says when to ask again.
  sessionDiff(sessionId: string, opts?: { ifNoneMatch?: string, base?: DiffBaseChoice }): Promise<SessionDiff>
  // One changed file with its hunks, for a large diff, against the same base (AgentService GetSessionFileDiff). Fails
  // with not_found for a file without changes against it.
  sessionFileDiff(sessionId: string, path: string, base?: DiffBaseChoice): Promise<SessionFileDiff>
  // What sessionDiff can compare with: branches, the default base, the commits since it (AgentService ListDiffBases).
  listDiffBases(sessionId: string): Promise<DiffBases>

  // Whether the user is looking at a session in this frontend (AgentService UpdateViewerPresence); renewed while focused.
  updateViewerPresence(sessionId: string, viewerId: string, focused: boolean): Promise<void>
  // The bytes of a file in the session's scope, for SendUserFile cards (AgentService ReadSentFile). Fails for a session
  // of another machine.
  readSentFile(sessionId: string, path: string): Promise<{ bytes: Uint8Array<ArrayBuffer>, mime: string, sha256: string }>
  // A ticket for reading the object store through the client (lib/session/objects.ts).
  createObjectTicket(): Promise<ObjectTicket>

  // Dictation and "Read aloud" (~/lib/speech): providers (local engines of the client's machine and the server's
  // global providers), the synced / device settings, transcribe, streamed synthesis, local model downloads, and the
  // admins' global provider keys.
  speech(): SpeechApi
  // Local LLM providers of the client's machine (Ollama, LM Studio, llama.cpp, MLX, vLLM, Jan, custom
  // OpenAI-compatible endpoints): detection, models, Ollama pulls. Per device, never synced (./localModels.ts).
  localModels(): LocalModelsApi
  // Provider balances, monthly spend and rate-limit windows (AgentService.GetProviderLimits; budgets and the admin
  // visibility policies forwarded to the server by the client, ~/lib/limits). Filtered by the server.
  limits(): LimitsApi
  // Bringing Claude Code's config and sessions from this machine to the user's server (~/lib/import).
  claudeImport(): ClaudeImportApi
  // Bringing a folder's Claude Code files into its .harness and AGENTS.md (~/lib/import/project).
  projectImport(): ProjectImportApi
  // Every tool Settings > Import lists, and the generic scan / run of the client's import engine (~/lib/import/sources).
  importSources(): ImportSourcesApi
  // ACP agents as session engines: the registry, installs, sign-in and agent modes (~/lib/acp). Device-local.
  acp(): AcpApi

  // MCP servers: Extensions > Connectors, and a session's commands and mentions (~/lib/mcp).
  mcp(): McpApi
  plugins(): PluginsApi
  extensions(): ExtensionsApi
  // Artifacts, Knowledge, auto memory, session export and transcript search (~/lib/library).
  library(): LibraryApi
  // Projects, boards, issues, tracker connections and folder links (~/lib/issues).
  issues(): IssuesApi
  // The session's real browser, shared with the agent's Browser* tools: availability and the Chrome for Testing
  // download, and the live view (BrowserConnection: screencast frames, tab state, agent actions; navigation and
  // input go back over it). See ~/lib/browser.
  browser(): BrowserApi
  // Saved SSH hosts and connections (device-local; the local client's, whichever client this window talks to).
  ssh(): SshApi
}

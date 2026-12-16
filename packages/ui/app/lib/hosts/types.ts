// Always-on hosts (docs/design/hosts.md), as the screens see them. What a host may do is the server's to say; here are
// only the words for it.

import type { MoveSessionRequest, SessionMoveCheck, SessionMoveProblem } from '~/gen/harness/agent/v1/agent_pb'
import type {
  AgentHost, AgentHostWorker, Attempt, AttemptGroup, CloudRunnerConfig, CloudRunnerStats, CloudSession,
  CreateAgentHostRequest, HostWork, StartAttemptsRequest, StartHostWorkRequest, UpdateAgentHostRequest
} from '~/gen/harness/relay/v1/hosts_pb'
import type { MessageFields } from '~~/modules/rpc/runtime/fields'
import { tt } from '~~/modules/locales/runtime'
import type { AttemptCheckVM, SessionMovedVM, CloudEnvironmentName } from '~/lib/session/types'

// The new-session menu's choice of "Cloud": the server picks a runner (docs/design/cloud-sessions.md).
export const CLOUD_HOST = 'cloud'

/** Runner settings with numeric byte counts. Zero and empty values use server defaults. */
export type RunnerConfigView = Omit<MessageFields<CloudRunnerConfig>, 'memoryBytes' | 'diskBytes' | 'cacheMaxBytes' | 'cacheScope'> & {
  memoryBytes: number
  diskBytes: number
  cacheMaxBytes: number
  cacheScope: 'user' | 'runner'
}

/** Resource usage of a hosted runner. */
export type CloudStatsView = MessageFields<CloudRunnerStats>

/** Session details visible on the cloud runner screen. */
export type CloudSessionView = Pick<CloudSession,
  'id' | 'hostName' | 'userName' | 'sessionId' | 'image' | 'repositoryKey' | 'error' | 'starts' | 'startedAt' | 'lastActiveAt'
> & {
  state: CloudEnvironmentName
  diskBytes: number
}

/** Per-user worker status shown on a host. */
export type HostWorkerView = Pick<AgentHostWorker, 'userId' | 'userName' | 'online' | 'workingSessions'>

/** Hosted machine with normalized capabilities and optional runner details. */
export type HostView = Omit<MessageFields<AgentHost>,
  'ownerUserId' | 'createdAt' | 'scope' | 'isolation' | 'diskFreeBytes' | 'workers' | 'cloud' | 'cloudStats'
> & {
  scope: 'user' | 'team' | 'cloud'
  isolation: 'none' | 'uid' | 'container' | ''
  diskFreeBytes: number
  workers: HostWorkerView[]
  cloud: RunnerConfigView | null
  cloudStats: CloudStatsView | null
}

/** Client names for host work states. */
export type WorkState = 'queued' | 'preparing' | 'running' | 'done' | 'failed' | 'cancelled' | 'expired'
/** How to publish the work when it finishes. */
export type WorkLanding = 'pull_request' | 'branch' | 'none'

/** Work summary with normalized job and environment states. */
export type HostWorkView = Pick<HostWork,
  'id' | 'hostId' | 'hostName' | 'repositoryKey' | 'branch' | 'title' | 'sessionId' | 'pullRequestUrl' | 'error' | 'createdAt' | 'cloud'
> & {
  state: WorkState
  cloudState: CloudEnvironmentName
}

/** The adapter derives host scope from team membership and runner configuration. */
export type NewHost = Omit<MessageFields<CreateAgentHostRequest>, 'scope' | 'cloud'> & {
  team: boolean
  runner?: RunnerConfigView
}

/** An omitted repository list leaves the policy untouched. An empty list explicitly clears it. */
export type HostChanges = {
  [Field in 'name' | 'draining' | 'maxSessions' | 'maxSessionsPerUser' | 'allowedRepositories' | 'groupId']?: NonNullable<UpdateAgentHostRequest[Field]>
} & { runner?: RunnerConfigView }

type StartOptions = { effort?: string, permissionMode?: string }

/** CLOUD_HOST asks the server to choose a runner. */
export type StartWork = Pick<StartHostWorkRequest,
  'hostId' | 'repositoryKey' | 'baseRef' | 'prompt' | 'model' | 'freshClone' | 'idempotencyKey'
> & StartOptions & { landing: WorkLanding }

/** A reason the target host may refuse a session move. */
export type MoveProblem = MessageFields<SessionMoveProblem>

/** The checked destination and the effective host permission mode. */
export type MoveCheck = Omit<MessageFields<SessionMoveCheck>, 'permissionMode'> & { permissionMode: string }

/** Move choices supplied separately from the source and destination IDs. */
export type MoveOptions = Pick<MoveSessionRequest, 'stopTurn' | 'message' | 'openPullRequest'>

/** Client names for attempt states. */
export type AttemptState = 'pending' | 'running' | 'idle' | 'failed' | 'discarding' | 'discarded'

/** One candidate with an optional test result. */
export type AttemptView = Pick<Attempt, 'index' | 'workId' | 'sessionId' | 'branch' | 'error' | 'kept'> & {
  state: AttemptState
  check: AttemptCheckVM | null
}

/** Local groups have an empty host ID and use worktrees in cwd. */
export type AttemptGroupView = Pick<AttemptGroup,
  'id' | 'prompt' | 'title' | 'hostId' | 'hostName' | 'cwd' | 'repositoryKey' | 'testCommand' | 'parallel' | 'budgetUsd' | 'keptIndex' | 'createdAt'
> & {
  prompts?: AttemptGroup['prompts']
  attempts: AttemptView[]
}

/** Optional optimized prompts follow attempt order. Zero parallelism uses account defaults. */
export type StartAttempts = Omit<MessageFields<StartAttemptsRequest>, keyof StartOptions | 'prompts'>
  & StartOptions & { prompts?: StartAttemptsRequest['prompts'] }

/** Operations on hosts, remote work, candidate groups and cloud sessions. */
export interface HostsApi {
  list(all?: boolean): Promise<HostView[]>
  // The token comes once.
  create(host: NewHost): Promise<{ host: HostView, deviceToken: string }>
  update(id: string, changes: HostChanges): Promise<HostView>
  remove(id: string): Promise<void>
  start(work: StartWork): Promise<HostWorkView>
  get(id: string): Promise<HostWorkView>
  listWork(hostId?: string): Promise<HostWorkView[]>
  cancel(id: string): Promise<HostWorkView>
  setAway(hostId: string): Promise<void>
  // The client of this window checks and moves its own session.
  checkMove(sessionId: string, hostId: string): Promise<MoveCheck>
  move(sessionId: string, hostId: string, o: MoveOptions): Promise<SessionMovedVM>
  startAttempts(s: StartAttempts): Promise<AttemptGroupView>
  getGroup(id: string): Promise<AttemptGroupView>
  listGroups(): Promise<AttemptGroupView[]>
  keepAttempt(groupId: string, index: number): Promise<AttemptGroupView>
  // After the user confirmed: the attempts other than the kept one go, with their checkouts and branches.
  discardAttempts(groupId: string): Promise<AttemptGroupView>
  // Cloud sessions: the caller's, or with a runner and admin rights everyone's on it.
  listCloudSessions(hostId?: string): Promise<CloudSessionView[]>
  stopCloudSession(id: string, end: boolean): Promise<CloudSessionView>
}

export function cloudStateText(state: CloudEnvironmentName): string {
  switch (state) {
    case 'starting': return tt('Starting')
    case 'running': return tt('Running')
    case 'idle': return tt('Idle')
    case 'removed': return tt('Removed')
    case 'failed': return tt('Failed')
    case 'ended': return tt('Ended')
  }
  return ''
}

export function emptyRunnerConfig(): RunnerConfigView {
  return { image: '', allowedImages: [], runtime: '', cpuMillis: 0, memoryBytes: 0, diskBytes: 0, pids: 0, idleTimeoutSeconds: 0, maxLifetimeSeconds: 0, cacheMaxBytes: 0, cacheScope: 'user', storageOptSize: false }
}

export function formatBytes(n: number): string {
  if (n <= 0) return ''
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = n
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`
}

// The row in the environment menu.
export function hostLoadText(h: HostView): string {
  if (!h.online) return h.queuedWork ? tt('offline, {0} waiting', [h.queuedWork]) : tt('offline')
  const load = `${h.workingSessions}/${h.maxSessions}`
  return h.queuedWork ? tt('{0}, {1} waiting', [load, h.queuedWork]) : load
}

export function isolationText(h: HostView): string {
  if (h.scope === 'user') return tt('One user')
  if (h.scope === 'cloud') return tt('A fresh container for each session')
  if (h.isolation === 'uid') return tt('A Unix user for each member')
  return h.isolation === 'none' ? tt('Cannot separate users: takes no work') : tt('Not started yet')
}

export function workStateText(w: HostWorkView): string {
  if (w.cloud && (w.state === 'queued' || w.state === 'preparing')) return tt('Starting the cloud machine…')
  switch (w.state) {
    case 'queued': return tt('Waiting for the machine')
    case 'preparing': return tt('Getting the code')
    case 'running': return tt('Running')
    case 'done': return tt('Done')
    case 'cancelled': return tt('Cancelled')
    case 'expired': return tt('Waited too long')
    case 'failed': return w.error ? tt('Failed: {0}', [w.error]) : tt('Failed')
  }
}

// host/owner/name, with what people paste in front of it taken off. The server checks it again.
export function repositoryKeyOf(input: string): string {
  return input.trim().replace(/^[a-z+]+:\/\//i, '').replace(/^git@([^:]+):/, '$1/').replace(/\.git$/, '').replace(/\/+$/, '').toLowerCase()
}

export function attemptStateText(a: AttemptView): string {
  switch (a.state) {
    case 'pending': return tt('Waiting for its turn')
    case 'running': return tt('Working')
    case 'idle': return tt('Finished its turn')
    case 'failed': return a.error ? tt('Failed: {0}', [a.error]) : tt('Failed')
    case 'discarding': return tt('Being removed')
    case 'discarded': return tt('Discarded')
  }
}

// One line about a test run: passed, failed with its code, refused or out of time.
export function attemptCheckText(c: AttemptCheckVM | null): string {
  if (!c) return ''
  if (c.refused) return tt('Tests not run: a deny rule covers the command')
  if (c.timedOut) return tt('Tests ran out of time')
  return c.exitCode === 0 ? tt('Tests passed') : tt('Tests failed (exit {0})', [c.exitCode])
}

const GiB = 1024 ** 3

// A runner's configuration as the settings form edits it: CPUs, GiB, minutes and hours; empty keeps the server's default.
export interface RunnerConfigForm {
  image: string
  allowedImages: string
  runtime: string
  cpus: string
  memoryGiB: string
  diskGiB: string
  pids: string
  idleMinutes: string
  lifetimeHours: string
  cacheGiB: string
  cacheScope: 'user' | 'runner'
  storageOptSize: boolean
}

export function runnerForm(c: RunnerConfigView | null): RunnerConfigForm {
  const v = c ?? emptyRunnerConfig()
  const n = (x: number, unit = 1) => (x ? String(Math.round((x / unit) * 100) / 100) : '')
  return {
    image: v.image,
    allowedImages: v.allowedImages.join('\n'),
    runtime: v.runtime,
    cpus: n(v.cpuMillis, 1000),
    memoryGiB: n(v.memoryBytes, GiB),
    diskGiB: n(v.diskBytes, GiB),
    pids: n(v.pids),
    idleMinutes: n(v.idleTimeoutSeconds, 60),
    lifetimeHours: n(v.maxLifetimeSeconds, 3600),
    cacheGiB: n(v.cacheMaxBytes, GiB),
    cacheScope: v.cacheScope,
    storageOptSize: v.storageOptSize
  }
}

export function runnerConfigFromForm(f: RunnerConfigForm): RunnerConfigView {
  const num = (s: string, unit = 1) => Math.max(0, Math.round((Number(s) || 0) * unit))
  return {
    image: f.image.trim(),
    allowedImages: f.allowedImages.split('\n').map(s => s.trim()).filter(Boolean),
    runtime: f.runtime,
    cpuMillis: num(f.cpus, 1000),
    memoryBytes: num(f.memoryGiB, GiB),
    diskBytes: num(f.diskGiB, GiB),
    pids: num(f.pids),
    idleTimeoutSeconds: num(f.idleMinutes, 60),
    maxLifetimeSeconds: num(f.lifetimeHours, 3600),
    cacheMaxBytes: num(f.cacheGiB, GiB),
    cacheScope: f.cacheScope,
    storageOptSize: f.storageOptSize
  }
}

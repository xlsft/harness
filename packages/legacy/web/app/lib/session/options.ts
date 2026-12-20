import { AgentService, type InitializeResponse } from '~/gen/harness/agent/v1/agent_pb'
import { AcpModelsStatus, type AcpAgent, type ListAcpAgentsRequestSchema } from '~/gen/harness/agent/v1/acp_pb'
import { Effort } from '~/gen/harness/llm/v1/content_pb'
import type { MessageInitShape } from '@bufbuild/protobuf'
import { getLifecycle, type SessionOwner } from '~/lib/session/lifecycle'
import { PERMISSION_MODE_CODES, permissionModeName } from './protocol/permissionMode'
import type { EffortName, PermissionModeName, SessionState } from '~/lib/session/types'
import { allowedModes, nextMode } from '~/utils/composer'
import type { ModelInfo } from './catalog'
import type { SessionTransport } from '~~/modules/rpc/runtime'

const EFFORT_TO_PB: Record<EffortName, Effort> = {
  low: Effort.LOW,
  medium: Effort.MEDIUM,
  high: Effort.HIGH,
  xhigh: Effort.XHIGH,
  max: Effort.MAX
}

// How often the ACP agents are listed again while a model probe runs.
const ACP_PROBE_POLL_MS = 1500

function createOptionState() {
  return {
    defaultModel: '',
    models: [] as ModelInfo[],
    effort: {} as Record<string, EffortName>,
    permissionModes: [] as PermissionModeName[],
    disabledModes: [] as PermissionModeName[],
    acpAgents: [] as AcpAgent[],
    acpSwitchRefusal: '',
    acpLoaded: false
  }
}

type OptionOwner = SessionOwner & ReturnType<typeof createOptionState> & {
  transport: Pick<SessionTransport, 'listModels' | 'setModel' | 'setEffort' | 'rpc' | 'initialize' | 'setPermissionMode'> | null
  sessions: Record<string, SessionState>
  currentId: string
  error: string
  quietly(request: Promise<unknown>): void
}

function defineOptions<Actions>(actions: Actions & ThisType<OptionOwner & Actions>) {
  return {
    state: createOptionState,
    mode: PERMISSION_MODE_CODES,
    effort: EFFORT_TO_PB,
    getters: {
      availableModes(state: ReturnType<typeof createOptionState>) {
        return allowedModes(state.disabledModes)
      }
    },
    actions
  }
}

function selectAcpOption(session: SessionState | undefined, field: 'currentModeId' | 'currentEffortId' | 'currentModelId', value: string) {
  const previous = session?.meta.acp?.[field]
  if (session?.meta.acp) session.meta.acp = { ...session.meta.acp, [field]: value }

  return function rollback() {
    // A different field may have been confirmed while this request was in flight.
    const current = session?.meta.acp
    if (!session || !current || previous === undefined || current[field] !== value) return
    session.meta.acp = { ...current, [field]: previous }
  }
}

/** Model catalog, ACP choices and permission policy composed into each session store. */
export const sessionOptions = defineOptions({
  // Startup and provider edits update the catalog without changing the selected session's model.
  async refreshModels({ reconcile = true, initial }: { reconcile?: boolean, initial?: InitializeResponse } = {}) {
    if (!this.transport) return
    const transport = this.transport
    const accept = getLifecycle(this).beginRead('models')
    const models = await transport.listModels(initial)
    if (!accept()) return
    this.models = models
    if (reconcile && this.currentId) await this.reconcileModel(this.currentId)
  },

  // A Harness session cannot keep a model that disappeared or went offline. ACP model ids belong to their own
  // agent and are reconciled by that agent, not by the server catalog.
  async reconcileModel(id: string) {
    const s = this.sessions[id]
    if (!s || s.meta.engine !== 'harness') return
    if (this.models.some(m => m.id === s.meta.model && !m.offline)) return
    const fallback = this.models.find(m => m.id === this.defaultModel && !m.offline) ?? this.models.find(m => !m.offline)
    if (fallback) await this.setModel(id, fallback.id)
  },

  // engine: the engine of the picked model; omitted means the session's own. Shows at once, rolled back when the
  // client refuses it.
  async setModel(id: string, model: string, engine?: string) {
    const s = this.sessions[id]
    const prev = s?.meta.model
    const rollback = selectAcpOption(s, 'currentModelId', model)
    if (s) s.meta.model = model
    try {
      await this.transport?.setModel(id, model, engine)
    } catch (err) {
      // A later manual choice wins over this request's rollback.
      if (s && s.meta.model === model) {
        s.meta.model = prev ?? s.meta.model
        rollback()
      }
      this.error = err instanceof Error ? err.message : String(err)
    }
  },

  // Switches an ACP session to one of its agent's modes. Shows at once, rolled back when the client refuses it.
  async setAcpMode(id: string, modeId: string) {
    const rollback = selectAcpOption(this.sessions[id], 'currentModeId', modeId)
    try {
      await this.transport?.rpc(AgentService).setAcpMode({ sessionId: id, modeId })
    } catch (err) {
      rollback()
      this.error = err instanceof Error ? err.message : String(err)
    }
  },

  // One of the agent's own effort levels; shows at once, rolled back when the client refuses it.
  async setAcpEffort(id: string, levelId: string) {
    const rollback = selectAcpOption(this.sessions[id], 'currentEffortId', levelId)
    try {
      await this.transport?.setEffort(id, Effort.UNSPECIFIED, levelId)
    } catch (err) {
      rollback()
      this.error = err instanceof Error ? err.message : String(err)
    }
  },

  // The next mode for Shift+Tab: the agent's own modes in a session on an agent, the client's cycle otherwise.
  cycleMode(id: string) {
    const s = this.sessions[id]
    if (!s) return
    if (s.meta.engine === 'harness') {
      this.quietly(this.setPermissionMode(id, nextMode(s.meta.permissionMode, this.permissionModes, this.disabledModes)))
      return
    }
    const modes = s.meta.acp?.modes ?? []
    if (!modes.length) return
    const at = modes.findIndex(m => m.id === s.meta.acp!.currentModeId)
    this.quietly(this.setAcpMode(id, modes[(at + 1) % modes.length]!.id))
  },

  // The ACP agents on this client (Settings, and the model list's groups). The list never waits for a model probe:
  // while an agent has one running it is listed again shortly, the only way the client tells how a probe went.
  async refreshAcpAgents(opts: MessageInitShape<typeof ListAcpAgentsRequestSchema> = {}) {
    if (!this.transport) return undefined
    const transport = this.transport
    const accept = getLifecycle(this).beginRead('agents')
    const list = await transport.rpc(AgentService).listAcpAgents(opts)
    if (!accept()) return undefined
    this.acpAgents = list.agents
    this.acpSwitchRefusal = list.sessionSwitchRefusal
    this.acpLoaded = true
    this.watchAcpProbes()
    return list
  },

  // An agent an action returned (install, sign-in): its probe may have just started.
  putAcpAgent(agent: AcpAgent) {
    this.acpAgents = this.acpAgents.some(a => a.id === agent.id) ? this.acpAgents.map(a => a.id === agent.id ? agent : a) : [...this.acpAgents, agent]
    this.watchAcpProbes()
  },

  watchAcpProbes() {
    if (!this.acpAgents.some(a => a.modelsStatus === AcpModelsStatus.PROBING)) return
    getLifecycle(this).probe(ACP_PROBE_POLL_MS, () => {
      this.quietly(this.refreshAcpAgents({ cachedOnly: true }))
    })
  },

  async setEffort(id: string, effort: EffortName) {
    const current = getLifecycle(this).observeConnection()
    const previous = this.effort[id]
    const session = this.sessions[id]
    const before = session?.meta.effort
    this.effort[id] = effort
    if (session) session.meta.effort = effort
    try {
      if (!this.transport) throw new Error('Not connected')
      await this.transport.setEffort(id, EFFORT_TO_PB[effort])
    } catch (cause) {
      if (!current() || session !== this.sessions[id] || this.effort[id] !== effort) return
      if (previous === undefined) Reflect.deleteProperty(this.effort, id)
      else this.effort[id] = previous
      if (session && before !== undefined && session.meta.effort === effort) session.meta.effort = before
      throw cause
    }
  },

  async setPermissionMode(id: string, mode: PermissionModeName) {
    const s = this.sessions[id]
    const prev = s?.meta.permissionMode
    if (s) s.meta.permissionMode = mode
    try {
      await this.transport?.setPermissionMode(id, PERMISSION_MODE_CODES[mode])
    } catch (err) {
      // Refused (e.g. the mode was just disabled by the server's policy): show the mode the session is in.
      if (s && prev && s.meta.permissionMode === mode) s.meta.permissionMode = prev
      this.error = err instanceof Error ? err.message : String(err)
      await this.refreshModes()
    }
  },

  applyModes(init: Pick<InitializeResponse, 'permissionModes' | 'disabledPermissionModes'>) {
    this.permissionModes = init.permissionModes.map(permissionModeName)
    this.disabledModes = init.disabledPermissionModes.map(permissionModeName).filter(m => m !== 'default')
  },

  // Reads the permission mode policy again (Initialize); failures keep the last known one.
  async refreshModes() {
    if (!this.transport) return
    try {
      const transport = this.transport
      const accept = getLifecycle(this).beginRead('modes')
      const init = await transport.initialize()
      if (accept()) this.applyModes(init)
    } catch {
      // Unreachable for now; the next poll tries again.
    }
  }
})

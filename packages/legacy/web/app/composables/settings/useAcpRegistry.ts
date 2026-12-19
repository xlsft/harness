import { computed, onScopeDispose, reactive, ref, watch } from 'vue'
import type { AcpAgent, AcpAuthMethod } from '~/gen/harness/agent/v1/acp_pb'
import { useAcpStore } from '~/stores/acp.store'
import { useConnectionStore } from '~/stores/connection.store'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { useSettingsAction } from './useSettingsAction'

/**
 * Coordinate ACP settings with the session registry that owns model probes.
 * @returns The installed and filtered rows, current login instructions and connection-scoped commands.
 */
export function useAcpRegistry() {
  const acp = useAcpStore()
  const connection = useConnectionStore()
  const session = useSessionStore()
  const toast = useToast()
  const { error, run } = useSettingsAction()
  const filter = ref<string>('')
  const loading = ref<boolean>(true)
  const offline = ref<boolean>(false)
  const logins = reactive(new Map<string, { line: string, env: string[] }>())
  const pending = reactive(new Set<string>())
  const progress = reactive(new Map<string, { percent: number, text: string }>())
  let disposed = false
  let revision = 0

  async function load(refresh = false) {
    const current = ++revision
    await run(async () => {
      const next = await session.refreshAcpAgents({ refresh })
      if (next && current === revision) offline.value = !!next.registryError
    })
    if (current === revision) loading.value = false
  }

  async function change(id: string, action: () => Promise<AcpAgent | undefined>) {
    if (pending.has(id)) return false
    pending.add(id)
    const version = connection.version
    return run(async () => {
      try {
        const agent = await action()
        if (agent && version === connection.version) {
          session.putAcpAgent(agent)
          if (!agent.installed) logins.delete(id)
        }
      } finally {
        if (version === connection.version) {
          pending.delete(id)
          progress.delete(id)
        }
      }
    })
  }

  function install(id: string, update = false) {
    return change(id, () => {
      const status = reactive({ percent: 0, text: tt('Starting…') })
      progress.set(id, status)
      const send = update ? acp.updateAgent : acp.installAgent
      return send(id, (event) => {
        if (event.bytesTotal) status.percent = Math.round(Number(event.bytesDone) / Number(event.bytesTotal) * 100)
        status.text = event.message
      })
    })
  }

  function authenticate({ id: agentId, name }: AcpAgent, method?: AcpAuthMethod) {
    const version = connection.version
    return change(agentId, async () => {
      const result = await acp.authenticateAcpAgent(method ? { agentId, methodId: method.id } : { agentId, verify: true })
      if (version !== connection.version || disposed) return result.agent
      if (result.authenticated) {
        logins.delete(agentId)
        if (method) toast.add({ title: tt('Signed in to {0}', [name]), color: 'neutral' })
      } else if (!method) {
        toast.add({ title: tt('Not signed in yet'), description: tt('Finish the login, then check again.'), color: 'neutral' })
      } else if (result.terminal || result.envVars.length) {
        logins.set(agentId, { line: result.terminal?.shellLine ?? '', env: result.envVars })
      }
      return result.agent
    })
  }

  function resolveRow(agent: AcpAgent) {
    const { id } = agent
    return { agent, busy: pending.has(id), progress: progress.get(id), login: logins.get(id) }
  }

  const installed = computed(() => session.acpAgents.filter(a => a.installed).map(resolveRow))
  const others = computed(() => {
    const q = filter.value.trim().toLowerCase()
    return session.acpAgents.filter(a => !a.installed && (!q || `${a.name} ${a.id} ${a.description}`.toLowerCase().includes(q))).map(resolveRow)
  })

  watch(() => connection.version, () => {
    progress.clear()
    pending.clear()
    logins.clear()
    loading.value = true
    offline.value = false
    void load()
  }, { immediate: true, flush: 'sync' })
  onScopeDispose(() => {
    disposed = true
  })

  return {
    filter, loading, offline, error, installed, others,
    load, install, authenticate, uninstall: (id: string) => change(id, () => acp.uninstallAgent(id))
  }
}

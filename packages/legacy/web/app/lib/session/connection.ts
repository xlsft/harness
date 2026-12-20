import { SshHostService } from '~/gen/harness/agent/v1/ssh_hosts_pb'
import { markRaw, shallowRef, watch } from 'vue'
import type { InitializeResponse } from '~/gen/harness/agent/v1/agent_pb'
import { cloudInstanceId } from '~/lib/ssh'
import { useRecoveryStore } from '~/stores/recovery.store'
import { useSshStore } from '~/stores/ssh.store'
import { browserAgentToken, ConnectTransport, type SessionTransport } from '~~/modules/rpc/runtime'
import { getLifecycle, type SessionOwner } from './lifecycle'
import { setObjectTicketSource } from './objects'

const LIST_POLL_MS = 4000
const MODES_POLL_MS = 30_000

/** @returns The active transport, connection status and identity for one session store. */
export function createConnectionState() {
  const transport = shallowRef<SessionTransport | null>(null)
  const connectionVersion = shallowRef(0)
  const recovery = useRecoveryStore()
  let sequence = 0
  watch(transport, (client) => {
    connectionVersion.value = client ? ++sequence : 0
    recovery.clear()
  }, { flush: 'sync' })

  return {
    transport,
    connectionVersion,
    ready: false,
    error: '',
    // The client stopped answering (network error, process gone); the desktop app reconnects on this.
    connectionLost: false,
    userEmail: '',
    clientVersion: '',
    serverVersion: '',
    // The signed-in account as the desktop shell reports it (whoami); empty on the web.
    account: { name: '', server: '', role: '' }
  }
}

type Owner = SessionOwner & Omit<ReturnType<typeof createConnectionState>, 'transport' | 'connectionVersion'> & {
  transport: SessionTransport | null
  defaultModel: string
  init(transport?: SessionTransport): Promise<void>
  applyModes(init: InitializeResponse): void
  refreshList(): Promise<void>
  refreshDeviceSettings(): Promise<void>
  refreshAcpAgents(): Promise<unknown>
  refreshModels(options?: { reconcile?: boolean, initial?: InitializeResponse }): Promise<void>
  refreshModes(): Promise<void>
  quietly(request: Promise<unknown>): void
}

/** Select the local or tunneled client and initialize the session store for the active host. */
export const connectionActions = {
  connectWeb(origin: string) {
    this.transport = markRaw(new ConnectTransport(origin, '', undefined, true))
  },
  async connect(url: string, token: string) {
    await this.init(new ConnectTransport(url, token))
  },
  async init(transport?: SessionTransport) {
    const lifecycle = getLifecycle(this)
    if (this.ready || lifecycle.disposed) return
    const config = useRuntimeConfig()
    if (!transport && !config.public.agentUrl) {
      this.error = 'No client endpoint configured'
      return
    }
    const local = transport ?? new ConnectTransport(
      String(config.public.agentUrl),
      browserAgentToken(String(config.public.agentToken ?? ''))
    )
    let selected = local
    const ssh = useSshStore()
    ssh.attach(local.rpc(SshHostService))
    if (import.meta.client) {
      const current = lifecycle.observeConnection()
      const live = await ssh.restore()
      if (!current()) return
      if (ssh.unavailable) {
        this.transport = null
        return
      }
      if (live) {
        const instanceId = cloudInstanceId(live.hostId)
        const cloud = instanceId ? { instanceId, local } : undefined
        selected = new ConnectTransport(live.url, live.token, cloud)
      }
    }
    this.transport = markRaw(selected)
    const client = this.transport
    const active = lifecycle.observeConnection()
    const release = setObjectTicketSource(() => client.createObjectTicket(), shallowRef(null))
    const stop = watch(() => this.transport, release, { flush: 'sync', once: true })
    lifecycle.bindTickets(() => {
      stop()
      release()
    })
    try {
      const init = await client.initialize()
      if (!active()) return
      this.userEmail = init.userEmail
      this.clientVersion = init.clientVersion
      this.serverVersion = init.serverVersion
      this.defaultModel = init.defaultModel
      this.applyModes(init)
      await this.refreshModels({ reconcile: false, initial: init })
      if (!active()) return
      await this.refreshList()
      if (!active()) return
      this.ready = true
      this.quietly(this.refreshDeviceSettings())
      this.quietly(this.refreshAcpAgents())
      if (import.meta.client) {
        // The catalog changes on the server (an admin, a provider's list): coming back to the app picks it up.
        lifecycle.poll({
          focus: () => this.quietly(this.refreshModels()),
          list: () => this.quietly(this.refreshList()),
          modes: () => this.refreshModes(),
          listMs: LIST_POLL_MS,
          modesMs: MODES_POLL_MS
        })
      }
    } catch (err) {
      if (!active()) return
      this.error = err instanceof Error ? err.message : String(err)
    }
  },

  async reconnectSshHost() {
    try {
      await useSshStore().reconnect()
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }
} satisfies ThisType<Owner>

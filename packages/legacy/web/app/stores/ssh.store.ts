import type { MessageInitShape } from '@bufbuild/protobuf'
import type { Client } from '@connectrpc/connect'
import type { ConnectSshHostResponse, SshHost, SshHostSchema, SshHostService } from '~/gen/harness/agent/v1/ssh_hosts_pb'
import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import { tt } from '~~/modules/locales/runtime'
import { cloudHostId, cloudInstanceId, readActiveHost, writeActiveHost, type ActiveSshHost } from '~/lib/ssh'

const SSH_CHECK_INTERVAL_MS = 5000

/** Owns host operations on the local client even when session traffic runs through a tunnel. */
export const useSshStore = defineStore('ssh', () => {
  let local: Client<typeof SshHostService> | undefined
  let revision = 0
  let checkSequence = 0
  let appliedCheck = 0
  const hosts = shallowRef<SshHost[]>([])
  const host = shallowRef<ActiveSshHost | null>(null)
  const unavailable = shallowRef(false)
  const lost = shallowRef<boolean>(false)

  function client() {
    if (!local) throw new Error('Not connected')
    return local
  }

  const methods = {
    attach(api: Client<typeof SshHostService>) {
      local = api
      revision++
      hosts.value = []
      host.value = null
      lost.value = false
      unavailable.value = false
    },
    async restore() {
      const saved = readActiveHost()
      if (!saved) return
      const source = client()
      try {
        const { connections } = await source.listSshConnections({}, { timeoutMs: SSH_CHECK_INTERVAL_MS })
        if (source !== local) return
        const active = connections.find(item => item.hostId === saved.hostId)
        if (active && (!cloudInstanceId(saved.hostId) || (active.url && active.token))) {
          host.value = saved
          return active
        }
      } catch {
        // An unverified tunnel must never redirect session traffic to this machine.
        if (source !== local) return
      }
      unavailable.value = true
      lost.value = true
      host.value = saved
    },
    async refreshEnvironments() {
      try {
        await methods.list()
      } catch {
        // Keep the last directory while local SSH is temporarily unreachable.
        return
      }
    },
    async list() {
      if (!local) return
      const request = ++revision
      const result = await local.listSshHosts({})
      if (request === revision) hosts.value = result.hosts
    },
    async save(host: MessageInitShape<typeof SshHostSchema>) {
      const source = client()
      const result = await source.saveSshHost({ host })
      if (source === local) await methods.list()
      return result.host
    },
    async remove(id: string) {
      const source = client()
      await source.deleteSshHost({ id })
      if (source !== local) return
      if (host.value?.hostId === id) {
        // DeleteSshHost already disconnected the tunnel on the local client.
        writeActiveHost(null)
        host.value = null
        window.location.reload()
        return
      }
      await methods.list()
    },
    async checkKey(id: string, signal: AbortSignal, forget = false) {
      const source = client()
      if (forget) await source.forgetSshHostKey({ id }, { signal })
      return source.checkSshHostKey({ id }, { signal })
    },
    async connectCloud(instanceId: string, signal?: AbortSignal) {
      const source = client()
      let ready = false
      for await (const stage of source.connectCloudInstance({ instanceId, origin: window.location.origin }, { signal })) {
        if (stage.connection) {
          const { hostId, url, token } = stage.connection
          if (hostId !== cloudHostId(instanceId) || !url || !token) throw new Error(tt('Not connected'))
          ready = true
        }
      }
      if (!ready || source !== local || signal?.aborted) throw new Error(tt('Not connected'))
    },
    async connect(id: string, onStage?: (stage: ConnectSshHostResponse) => void, signal?: AbortSignal, fingerprint?: string) {
      const source = client()
      if (fingerprint !== undefined) await source.trustSshHostKey({ id, fingerprint }, { signal })
      let hostId: string | undefined
      for await (const stage of source.connectSshHost({ id, origin: window.location.origin }, { signal })) {
        // The ready frame contains a bearer token and belongs only to the local client.
        if (stage.connection) hostId = stage.connection.hostId
        else onStage?.(stage)
      }
      if (hostId === undefined) throw new Error('The connection ended before it was ready')
      return hostId
    },
    enter(active: ActiveSshHost) {
      writeActiveHost(active)
      if (cloudInstanceId(active.hostId)) {
        const next = new URL(window.location.href)
        for (const key of ['cwd', 'fork', 'issue', 'session']) next.searchParams.delete(key)
        next.searchParams.set('new', '1')
        window.location.replace(next.href)
        return
      }
      window.location.reload()
    },
    async leave() {
      const active = host.value
      writeActiveHost(null)
      try {
        if (active) await local?.disconnectSshHost({ id: active.hostId })
      } catch {
        // The next window uses the local client even if the tunnel has already gone away.
      }
      window.location.reload()
    },
    async checkConnection() {
      const active = host.value
      if (!active || !local || unavailable.value) return
      const check = ++checkSequence
      try {
        const { connections } = await local.listSshConnections({}, { timeoutMs: SSH_CHECK_INTERVAL_MS })
        // A newer failure also invalidates older successful replies.
        if (active !== host.value || check < appliedCheck) return
        appliedCheck = check
        lost.value = !connections.some(item => item.hostId === active.hostId)
      } catch {
        if (active !== host.value || check < appliedCheck) return
        appliedCheck = check
        lost.value = true
      }
    },
    async reconnect() {
      if (!host.value || !local) return
      const instance = cloudInstanceId(host.value.hostId)
      if (instance) await methods.connectCloud(instance)
      else await methods.connect(host.value.hostId)
      window.location.reload()
    }
  }
  watch(host, (active, _, cleanup) => {
    if (!active || unavailable.value) return
    const timer = setInterval(methods.checkConnection, SSH_CHECK_INTERVAL_MS)
    cleanup(() => clearInterval(timer))
  }, { flush: 'sync' })

  return { unavailable: unavailable as Readonly<typeof unavailable>, hosts: hosts as Readonly<typeof hosts>, host: host as Readonly<typeof host>, lost: lost as Readonly<typeof lost>, ...methods }
})

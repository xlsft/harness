import type { MessageInitShape } from '@bufbuild/protobuf'
import type { Client } from '@connectrpc/connect'
import type { ConnectSshHostResponse, SshHost, SshHostSchema, SshHostService } from '~/gen/harness/agent/v1/ssh_hosts_pb'
import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import { readActiveHost, writeActiveHost, type ActiveSshHost } from '~/lib/ssh'

const SSH_CHECK_INTERVAL_MS = 5000

/** Owns host operations on the local client even when session traffic runs through a tunnel. */
export const useSshStore = defineStore('ssh', () => {
  let local: Client<typeof SshHostService> | undefined
  let revision = 0
  let checkSequence = 0
  let appliedCheck = 0
  const hosts = shallowRef<SshHost[]>([])
  const host = shallowRef<ActiveSshHost | null>(null)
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
    },
    async restore() {
      const saved = readActiveHost()
      if (!saved) return
      const source = client()
      try {
        const { connections } = await source.listSshConnections({})
        if (source !== local) return
        const active = connections.find(item => item.hostId === saved.hostId)
        if (active) {
          host.value = saved
          return active
        }
      } catch {
        // A failed discovery also falls back to the local client on reload.
      }
      if (source === local) writeActiveHost(null)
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
      if (!active || !local) return
      const check = ++checkSequence
      try {
        const { connections } = await local.listSshConnections({})
        // A slow poll is useful until a newer successful poll has superseded it.
        if (active !== host.value || check < appliedCheck) return
        appliedCheck = check
        lost.value = !connections.some(item => item.hostId === active.hostId)
      } catch {
        // The session layer handles a local client outage. Keep the last known tunnel state.
        return
      }
    },
    async reconnect() {
      if (!host.value || !local) return
      await methods.connect(host.value.hostId)
      window.location.reload()
    }
  }
  watch(host, (active, _, cleanup) => {
    if (!active) return
    const timer = setInterval(methods.checkConnection, SSH_CHECK_INTERVAL_MS)
    cleanup(() => clearInterval(timer))
  }, { flush: 'sync' })

  return { hosts: hosts as Readonly<typeof hosts>, host: host as Readonly<typeof host>, lost: lost as Readonly<typeof lost>, ...methods }
})

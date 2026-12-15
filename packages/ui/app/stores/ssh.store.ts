import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import { readActiveHost, writeActiveHost, type ActiveSshHost, type SshApi } from '~/lib/ssh'

const SSH_CHECK_INTERVAL_MS = 5000

/** Owns host operations on the local client even when session traffic runs through a tunnel. */
export const useSshStore = defineStore('ssh', () => {
  let local: SshApi | undefined
  let checkSequence = 0
  let appliedCheck = 0
  const host = shallowRef<ActiveSshHost | null>(null)
  const lost = shallowRef<boolean>(false)

  function client() {
    if (!local) throw new Error('Not connected')
    return local
  }

  const methods = {
    attach(api: SshApi) {
      local = api
      host.value = null
      lost.value = false
    },
    async restore() {
      const saved = readActiveHost()
      if (!saved) return
      const source = client()
      const connections = await source.connections().catch(() => [])
      if (source !== local) return
      const active = connections.find(item => item.hostId === saved.hostId)
      if (!active) {
        writeActiveHost(null)
        return
      }
      host.value = saved
      return active
    },
    async list() {
      return local?.list() ?? []
    },
    save: (...args: Parameters<SshApi['save']>) => local?.save(...args),
    remove: (...args: Parameters<SshApi['remove']>) => local?.remove(...args),
    checkKey: (...args: Parameters<SshApi['checkKey']>) => client().checkKey(...args),
    trustKey: (...args: Parameters<SshApi['trustKey']>) => client().trustKey(...args),
    forgetKey: (...args: Parameters<SshApi['forgetKey']>) => client().forgetKey(...args),
    async connect(id: string, onStage: Parameters<SshApi['connect']>[2], signal: AbortSignal) {
      const result = await client().connect(id, window.location.origin, onStage, signal)
      return result.hostId
    },
    enter(active: ActiveSshHost) {
      writeActiveHost(active)
      window.location.reload()
    },
    async leave() {
      const active = host.value
      writeActiveHost(null)
      try {
        if (active) await local?.disconnect(active.hostId)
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
        const connections = await local.connections()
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
      await local.connect(host.value.hostId, window.location.origin, () => {})
      window.location.reload()
    }
  }
  watch(host, (active, _, cleanup) => {
    if (!active) return
    const timer = setInterval(methods.checkConnection, SSH_CHECK_INTERVAL_MS)
    cleanup(() => clearInterval(timer))
  }, { flush: 'sync' })

  return { host: host as Readonly<typeof host>, lost: lost as Readonly<typeof lost>, ...methods }
})

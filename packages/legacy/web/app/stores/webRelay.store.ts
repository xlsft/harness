import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import { tt } from '~~/modules/locales/runtime'
import { newUuid } from '~~/modules/platform/identity'
import type { SessionInfo } from '~/gen/harness/agent/v1/agent_pb'
import { CommandAck_Outcome, DeliveryState, RelayService, type Host } from '~/gen/harness/relay/v1/relay_pb'
import { useSessionClient } from '~/lib/session/client'
import { createSessionState, reduce, sessionMeta } from '~/lib/session/reducer'
import type { SessionState } from '~/lib/session/types'

const RELAY_HEADERS = { 'X-Harness-Frontend': 'web' }
const RELAY_STALL_MS = 65_000
const RELAY_RETRY_MS = 1500

/** Browse the signed-in user's devices and follow one remote agent at a time. */
export const useWebRelayStore = defineStore('webRelay', () => {
  const { client, session } = useSessionClient()
  const hosts = shallowRef<Host[]>([])
  // Reinstalled clients can have new device IDs. Combine only offline labels, never live command targets.
  const machines = computed(() => {
    const groups = new Map<string, { host: Host, sessions: SessionInfo[] }>()
    for (const host of hosts.value) {
      const key = host.online ? 'live:' + host.hostId : 'offline:' + (host.deviceName || host.deviceId || host.hostId)
      const group = groups.get(key)
      if (group) group.sessions.push(...host.sessions)
      else groups.set(key, { host, sessions: [...host.sessions] })
    }
    return Array.from(groups.values(), (group) => {
      group.sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      return group
    })
  })
  const current = ref<SessionState>()
  const state = ref<{
    loading?: boolean
    pending?: boolean
    online?: boolean
    error?: string
    failure?: string
    notice?: string
    reconnecting?: boolean
  }>({})
  let listing: AbortController | undefined
  let viewer: AbortController | undefined
  let retry: ReturnType<typeof setTimeout> | undefined

  const methods = {
    close() {
      clearTimeout(retry)
      viewer?.abort()
      viewer = undefined
      current.value = undefined
      state.value.online = state.value.pending = state.value.reconnecting = undefined
      state.value.failure = state.value.notice = undefined
    },
    reset() {
      methods.close()
      listing?.abort()
      hosts.value = []
      state.value = {}
    },
    async load() {
      listing?.abort()
      const { signal } = listing = new AbortController()
      state.value.loading = true
      state.value.error = undefined
      try {
        const result = await client().rpc(RelayService).listHosts({}, { signal })
        if (!signal.aborted) hosts.value = result.hosts
      } catch {
        if (!signal.aborted) state.value.error = tt('Could not load remote sessions.')
      } finally {
        if (!signal.aborted) state.value.loading = undefined
      }
    },
    open(info: SessionInfo) {
      methods.close()
      current.value = createSessionState(info.id, sessionMeta(info))
      void methods.follow(info.id)
    },
    async follow(sessionId: string, attempt = 0) {
      clearTimeout(retry)
      viewer?.abort()
      state.value.pending = undefined
      const controller = viewer = new AbortController()
      const signal = controller.signal
      let timer: ReturnType<typeof setTimeout> | undefined
      function arm() {
        clearTimeout(timer)
        timer = setTimeout(() => controller.abort(), RELAY_STALL_MS)
      }
      arm()
      try {
        const stream = client().rpc(RelayService).subscribeSession({
          sessionId, afterSeq: BigInt(current.value?.lastSeq ?? 0)
        }, { signal, headers: RELAY_HEADERS })
        for await (const { event } of stream) {
          if (signal.aborted || !current.value) break
          arm()
          if (event.case === 'sessionEvent') {
            reduce(current.value, event.value)
            if (event.value.event.case === 'userMessage' || event.value.event.case === 'turnFinished') state.value.notice = undefined
          }
          if (event.case === 'hostState') {
            state.value.online = event.value.online
            state.value.reconnecting = undefined
            state.value.failure = undefined
            attempt = 0
          }
        }
      } catch {
        if (viewer === controller && current.value) state.value.failure = tt('Connection to this session was interrupted.')
      } finally {
        clearTimeout(timer)
      }
      if (viewer !== controller || !current.value) return
      state.value.online = undefined
      state.value.reconnecting = true
      if (attempt < 3) retry = setTimeout(() => methods.follow(sessionId, attempt + 1), RELAY_RETRY_MS * 2 ** attempt)
    },
    async command(text?: string) {
      if (!current.value || !state.value.online || state.value.pending || !viewer) return
      const { signal } = viewer
      const sessionId = current.value.meta.id
      state.value.pending = true
      state.value.notice = state.value.failure = undefined
      try {
        const relay = client().rpc(RelayService)
        const options = { waitForAck: true, idempotencyKey: newUuid(), frontend: 'web' }
        const call = { signal, headers: RELAY_HEADERS }
        const { result } = text
          ? await relay.sendUserMessage({ request: { sessionId, uuid: newUuid(), content: [{ block: { case: 'text', value: { text } } }] }, options }, call)
          : await relay.interrupt({ request: { sessionId }, options }, call)
        if (signal.aborted) return
        if (result?.delivery === DeliveryState.QUEUED) state.value.notice = tt('Queued for delivery')
        else if (result?.ack?.outcome !== CommandAck_Outcome.OK) throw new Error('Command rejected')
        return true
      } catch {
        if (!signal.aborted) state.value.failure = tt('Could not confirm delivery. Check the session before trying again.')
      } finally {
        if (viewer?.signal === signal) state.value.pending = undefined
      }
    }
  }
  watch(() => session.connectionVersion, methods.reset, { flush: 'sync' })
  return { machines, hosts: hosts as Readonly<typeof hosts>, current: current as Readonly<typeof current>, state: state as Readonly<typeof state>, ...methods }
})

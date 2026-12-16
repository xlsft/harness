import { onMounted, ref, shallowReactive, shallowRef, watch } from 'vue'
import { errorText } from '~/lib/error'
import { PreviewServer_Status, type PreviewServer } from '~/gen/harness/agent/v1/preview_pb'
import { useBrowserStore } from '~/stores/browser.store'
import { useConnectionStore } from '~/stores/connection.store'

// Preview processes are local to the client and have no event stream.
const POLL_MS = 3000

/** Polls the current session's preview servers only while their pane is open. */
export function usePreviewServers(sessionId: () => string) {
  const browser = useBrowserStore()
  const connection = useConnectionStore()
  const shown = shallowRef<PreviewServer[]>([])
  const logsOf = ref<string>('')
  const errorsOnly = ref<boolean>(false)
  const lines = shallowRef<string[]>([])
  const failure = ref<string>('')
  const stops = shallowReactive(new Map<string, { pending?: boolean, error?: string }>())

  // One request per resource. Clearing the token invalidates late successes and failures,
  // including a response after closing and reopening the same server.
  let listing: symbol | undefined
  let reading: symbol | undefined

  async function refresh() {
    if (listing) return
    const request = Symbol()
    listing = request
    try {
      const { servers } = await browser.listPreviewServers({ sessionId: sessionId() })
      if (listing !== request) return
      shown.value = servers.filter(s => s.status !== PreviewServer_Status.STOPPED && s.status !== PreviewServer_Status.UNSPECIFIED)
      for (const id of stops.keys()) {
        if (!shown.value.some(s => s.serverId === id && s.status !== PreviewServer_Status.EXITED)) stops.delete(id)
      }
      if (logsOf.value && !shown.value.some(s => s.serverId === logsOf.value)) logsOf.value = ''
    } catch {
      // Keep the last list until the client answers again.
    }
    if (listing !== request) return
    listing = undefined
    await readLogs()
  }

  async function readLogs() {
    if (!logsOf.value || reading) return
    const request = Symbol()
    reading = request
    try {
      const { lines: got } = await browser.getPreviewLogs({ sessionId: sessionId(), serverId: logsOf.value, errorsOnly: errorsOnly.value })
      if (reading !== request) return
      lines.value = got
      failure.value = ''
    } catch (e) {
      if (reading === request) failure.value = errorText(e)
    } finally {
      if (reading === request) reading = undefined
    }
  }

  function toggleLogs(id: string) {
    logsOf.value = logsOf.value === id ? '' : id
  }

  async function stop({ serverId: id }: PreviewServer) {
    if (stops.get(id)?.pending) return
    const request = { pending: true }
    stops.set(id, request)
    let error: string | undefined
    try {
      await browser.stopPreviewServer({ sessionId: sessionId(), serverId: id })
    } catch (e) {
      error = errorText(e)
    }
    if (stops.get(id) !== request) return
    if (error) stops.set(id, { error })
    else stops.delete(id)
    listing = undefined
    await refresh()
  }

  watch([logsOf, errorsOnly], () => {
    reading = undefined
    lines.value = []
    failure.value = ''
    void readLogs()
  }, { flush: 'sync' })

  onMounted(() => {
    watch([sessionId, () => connection.version], ([id, version], _, cleanup) => {
      shown.value = []
      logsOf.value = ''
      errorsOnly.value = false
      failure.value = ''
      if (!id || !version) return
      void refresh()
      const timer = setInterval(() => void refresh(), POLL_MS)
      cleanup(() => {
        clearInterval(timer)
        stops.clear()
        listing = undefined
        reading = undefined
      })
    }, { immediate: true, flush: 'sync' })
  })

  return { shown, logsOf, errorsOnly, lines, failure, stops, toggleLogs, stop }
}

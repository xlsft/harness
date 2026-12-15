import { onMounted, ref, shallowRef, watch } from 'vue'
import { errorText } from '~/lib/error'
import type { PreviewServerVM } from '~/lib/browser/types'
import { useBrowserStore } from '~/stores/browser.store'
import { useConnectionStore } from '~/stores/connection.store'

// Preview processes are local to the client and have no event stream.
const POLL_MS = 3000

/** Polls the current session's preview servers only while their pane is open. */
export function usePreviewServers(sessionId: () => string) {
  const browser = useBrowserStore()
  const connection = useConnectionStore()
  const shown = shallowRef<PreviewServerVM[]>([])
  const logsOf = ref<string>('')
  const errorsOnly = ref<boolean>(false)
  const lines = shallowRef<string[]>([])
  const failure = ref<string>('')

  // One request per resource. Clearing the token invalidates late successes and failures,
  // including a response after closing and reopening the same server.
  let listing: symbol | undefined
  let reading: symbol | undefined
  let scope = 0

  async function refresh() {
    if (listing) return
    const request = Symbol()
    listing = request
    try {
      const servers = await browser.previewServers(sessionId())
      if (listing !== request) return
      shown.value = servers.filter(s => s.status !== 'stopped')
      if (logsOf.value && !shown.value.some(s => s.id === logsOf.value)) logsOf.value = ''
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
      const got = await browser.previewLogs(sessionId(), logsOf.value, { errorsOnly: errorsOnly.value })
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

  async function stop(s: PreviewServerVM) {
    const current = scope
    try {
      await browser.stopPreview(sessionId(), s.id)
    } catch (e) {
      if (current === scope && logsOf.value === s.id) failure.value = errorText(e)
    }
    if (current !== scope) return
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
        scope++
        listing = undefined
        reading = undefined
      })
    }, { immediate: true, flush: 'sync' })
  })

  return { shown, logsOf, errorsOnly, lines, failure, toggleLogs, stop }
}

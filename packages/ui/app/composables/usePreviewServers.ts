import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { PreviewServerVM } from '~/lib/browser/types'
import { useBrowserStore } from '~/stores/browser.store'

// Preview processes are local to the client and have no event stream.
const POLL_MS = 3000

/** Polls the current session's preview servers only while their pane is open. */
export function usePreviewServers(sessionId: () => string) {
  const browser = useBrowserStore()
  const servers = ref<PreviewServerVM[]>([])
  const shown = computed(() => servers.value.filter(s => s.status !== 'stopped'))
  const logsOf = ref('')
  const errorsOnly = ref(false)
  const lines = ref<string[]>([])
  const failure = ref('')

  function message(e: unknown) {
    return e instanceof Error ? e.message.replace(/^\[\w+\]\s*/, '') : String(e)
  }

  async function refresh() {
    try {
      servers.value = await browser.previewServers(sessionId())
    } catch {
      // Keeps the last list until the client answers again.
    }
    if (logsOf.value) await readLogs()
  }

  async function readLogs() {
    const id = logsOf.value
    try {
      const got = await browser.previewLogs(sessionId(), id, { errorsOnly: errorsOnly.value })
      if (logsOf.value !== id) return
      lines.value = got
      failure.value = ''
    } catch (e) {
      failure.value = message(e)
    }
  }

  function toggleLogs(id: string) {
    logsOf.value = logsOf.value === id ? '' : id
    lines.value = []
    failure.value = ''
    if (logsOf.value) void readLogs()
  }

  async function stop(s: PreviewServerVM) {
    try {
      await browser.stopPreview(sessionId(), s.id)
    } catch (e) {
      failure.value = message(e)
    }
    await refresh()
  }

  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => {
    void refresh()
    timer = setInterval(() => void refresh(), POLL_MS)
  })
  onBeforeUnmount(() => clearInterval(timer))
  watch(sessionId, () => {
    servers.value = []
    logsOf.value = ''
    lines.value = []
    void refresh()
  })
  watch(errorsOnly, () => {
    if (logsOf.value) void readLogs()
  })

  return { shown, logsOf, errorsOnly, lines, failure, toggleLogs, stop }
}

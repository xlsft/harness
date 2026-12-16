import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useBrowserStream } from './useBrowserStream'
import { useBrowserStore } from '~/stores/browser.store'
import { useConnectionStore } from '~/stores/connection.store'
import { useSessionStore } from '~/stores/session.store'
import type { BrowserAvailability } from '~/gen/harness/agent/v1/browser_pb'
import type { BrowserInstallHandle } from '~/lib/browser/types'
import type { SessionState } from '~/lib/session/types'
import { errorText } from '~/lib/error'

/**
 * @param session Current pane session, including its location.
 * @returns Browser controls, installation progress and commands for this session.
 */
export function useSessionBrowser(session: () => SessionState) {
  const store = useSessionStore()
  const browser = useBrowserStore()
  const connection = useConnectionStore()

  const remote = computed<boolean>(() => !!session().meta.remote)
  const connected = computed<boolean>(() => !!connection.version)
  const availability = ref<BrowserAvailability | null>(null)
  const installing = ref<number | null>(null)
  const error = ref<string>('')
  const chromeAvailable = ref<boolean>(false)
  const stopPhase = ref<'pending' | 'failed'>()
  let request = 0
  let installation: BrowserInstallHandle | undefined
  const stream = useBrowserStream(error)
  const streamId = computed<string | undefined>(() =>
    connected.value && !remote.value && availability.value?.available ? session().meta.id : undefined
  )

  async function openBrowser() {
    void stream.connect(streamId.value)
    const id = request
    try {
      const chrome = await browser.getRealChrome({ sessionId: session().meta.id })
      if (id === request) chromeAvailable.value = chrome.available
    } catch {
      if (id === request) chromeAvailable.value = false
    }
  }

  // Commands belong to the session in which they started, including any UI side effects.
  async function run(action: (sessionId: string) => Promise<unknown>) {
    const id = request
    error.value = ''
    try {
      await action(session().meta.id)
      return id === request
    } catch (e) {
      if (id === request) error.value = errorText(e)
      return false
    }
  }

  // Moves the browser to the user's Chrome or back, then reconnects to what runs now.
  async function switchChrome(on: boolean) {
    const current = request
    const switched = await run(sessionId => browser.useRealChrome({ sessionId, on }))
    if (!switched || current !== request) return
    invalidateRequests()
    void openBrowser()
  }

  function toggleRecording() {
    return run(sessionId => browser.recordBrowser({ sessionId, on: !stream.controls.recording.value }))
  }

  function invalidateRequests() {
    request++
    // The download belongs to the client. Only its progress stream belongs to this pane.
    installation?.cancel()
    installation = undefined
    installing.value = null
  }

  function reset() {
    stopPhase.value = undefined
    invalidateRequests()
    availability.value = null
    chromeAvailable.value = false
    error.value = ''
    stream.disconnect()
  }

  async function start() {
    reset()
    const id = request
    if (remote.value || !connected.value) return
    try {
      const { availability: available } = await browser.getBrowserAvailability({})
      if (id !== request) return
      availability.value = available ?? null
      void openBrowser()
    } catch (e) {
      if (id === request) error.value = errorText(e)
    }
  }

  async function install() {
    if (installing.value !== null) return
    installing.value = 0
    const id = request
    try {
      installation = browser.install((got, total) => {
        if (id === request) installing.value = total ? got / total : 0
      })
      const available = await installation.done
      if (id !== request) return
      if (available) availability.value = available
      await stream.connect(streamId.value)
    } catch (e) {
      if (id === request) error.value = errorText(e)
    } finally {
      if (id === request) {
        installing.value = null
        installation = undefined
      }
    }
  }

  function clearData() {
    return run(sessionId => browser.clearBrowserData({ sessionId }))
  }

  async function stopBrowser() {
    if (stopPhase.value === 'pending') return false
    reset()
    stopPhase.value = 'pending'
    const id = request
    const closed = await run(sessionId => browser.closeBrowser({ sessionId }))
    if (id !== request) return false
    stopPhase.value = closed ? undefined : 'failed'
    return closed
  }

  onMounted(start)
  onBeforeUnmount(reset)
  watch([() => session().meta.id, remote, () => connection.version], start, { flush: 'sync' })

  return {
    ...stream.controls, remote, connected, availability, installing, error,
    chromeAvailable, stopPhase, switchChrome, toggleRecording, start, install, clearData, stopBrowser,
    interrupt: () => store.interrupt(session().meta.id)
  }
}

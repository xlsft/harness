import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useBrowserSurface } from './useBrowserSurface'
import { useBrowserStore } from '~/stores/browser.store'
import { useConnectionStore } from '~/stores/connection.store'
import { useSessionStore } from '~/stores/session.store'
import type { BrowserConnection, BrowserConnectionState } from '~/lib/browser/connection'
import type { BrowserAvailabilityVM, BrowserInstallHandle, BrowserStateVM } from '~/lib/browser/types'
import type { SessionState } from '~/lib/session/types'
import { errorText } from '~/lib/error'

/** Owns the active session's browser connection and commands, independent of panel markup. */
export function useSessionBrowser(session: () => SessionState) {
  const store = useSessionStore()
  const browser = useBrowserStore()
  const connection = useConnectionStore()

  const remote = computed(() => !!session().meta.remote)

  const availability = ref<BrowserAvailabilityVM | null>(null)
  const installing = ref<number | null>(null)
  const state = ref<BrowserStateVM | null>(null)
  const link = ref<BrowserConnectionState>('idle')
  const error = ref('')
  const stopPhase = ref<'pending' | 'failed'>()
  const address = ref('')
  const editing = ref(false)
  let request = 0
  let conn: BrowserConnection | null = null
  let installation: BrowserInstallHandle | undefined
  let listeners: (() => void)[] = []
  const surface = useBrowserSurface(() => conn)

  const tabs = computed(() => state.value?.tabs ?? [])
  const tab = computed(() => tabs.value.find(t => t.id === state.value?.activeTabId) ?? tabs.value[0])
  const blank = computed(() => !tab.value?.url || tab.value.url === 'about:blank')
  const takenOver = computed(() => !!state.value?.takenOver)
  const realChrome = computed(() => !!state.value?.realChrome)
  const recording = computed(() => !!state.value?.recording)
  const chromeAvailable = ref(false)

  async function refreshChrome() {
    const id = request
    try {
      const chrome = await browser.realChrome(session().meta.id)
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
    const switched = await run(id => browser.useRealChrome(id, on))
    if (!switched || current !== request) return
    invalidateRequests()
    void connect()
    void refreshChrome()
  }

  function toggleRecording() {
    return run(id => browser.record(id, !recording.value))
  }

  async function connect(retryOpen = true) {
    disconnect()
    error.value = ''
    if (remote.value || !connection.version || !availability.value?.available) return
    let c: BrowserConnection
    try {
      c = browser.open(session().meta.id, surface.viewportOption())
    } catch (e) {
      error.value = errorText(e)
      return
    }
    conn = c
    listeners = [
      c.onFrame(surface.render),
      c.onState((s) => {
        state.value = s
        if (!editing.value) address.value = tab.value?.url === 'about:blank' ? '' : tab.value?.url ?? ''
      }),
      c.onError(m => (error.value = m)),
      c.onConnectionChange(s => (link.value = s))
    ]
    try {
      await c.connect()
    } catch (e) {
      if (conn !== c) return
      if (!retryOpen || !/not open/i.test(errorText(e))) {
        error.value = errorText(e)
        return
      }
      try {
        await store.resume(session().meta.id)
        if (conn === c) await connect(false)
      } catch (err) {
        if (conn === c) error.value = errorText(err)
      }
    }
  }
  function disconnect() {
    for (const unsubscribe of listeners) unsubscribe()
    listeners = []
    conn?.close()
    conn = null
    link.value = 'idle'
    state.value = null
    surface.clear()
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
    editing.value = false
    address.value = ''
    error.value = ''
    disconnect()
  }

  async function start() {
    reset()
    const id = request
    if (remote.value || !connection.version) return
    try {
      const available = await browser.availability()
      if (id !== request) return
      availability.value = available
      void connect()
      void refreshChrome()
    } catch (e) {
      if (id === request) error.value = errorText(e)
    }
  }
  onMounted(start)
  onBeforeUnmount(reset)
  watch([() => session().meta.id, remote, () => connection.version], start, { flush: 'sync' })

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
      await connect()
    } catch (e) {
      if (id === request) error.value = errorText(e)
    } finally {
      if (id === request) {
        installing.value = null
        installation = undefined
      }
    }
  }

  function go() {
    let u = address.value.trim()
    if (!u) return
    if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = /^(localhost|127\.|\[::1\])/.test(u) ? `http://${u}` : /\s/.test(u) || !u.includes('.') ? `https://duckduckgo.com/?q=${encodeURIComponent(u)}` : `https://${u}`
    conn?.navigate(u)
    editing.value = false
    surface.view.canvas.value?.focus()
  }

  function clearData() {
    return run(id => browser.clearData(id))
  }

  async function stopBrowser() {
    if (stopPhase.value === 'pending') return false
    reset()
    stopPhase.value = 'pending'
    const id = request
    const closed = await run(sessionId => browser.close(sessionId))
    if (id !== request) return false
    stopPhase.value = closed ? undefined : 'failed'
    return closed
  }

  const navigation = {
    newTab: () => conn?.newTab(),
    switchTab: (id: string) => conn?.switchTab(id),
    closeTab: (id: string) => conn?.closeTab(id),
    back: () => conn?.back(),
    forward: () => conn?.forward(),
    reload: () => tab.value?.loading ? conn?.stop() : conn?.reload(),
    takeover: () => conn?.takeover(!takenOver.value)
  }

  return {
    remote, connected: computed(() => !!connection.version), availability, installing, state, link, error,
    address, editing, tabs, tab, blank, takenOver, realChrome, recording, chromeAvailable,
    view: surface.view, navigation, stopPhase, switchChrome, toggleRecording, start, install, go, clearData, stopBrowser
  }
}

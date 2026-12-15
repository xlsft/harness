import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useBrowserSurface } from './useBrowserSurface'
import { useBrowserStore } from '~/stores/browser.store'
import { useConnectionStore } from '~/stores/connection.store'
import { useSessionStore } from '~/stores/session.store'
import type { BrowserConnection, BrowserConnectionState } from '~/lib/browser/connection'
import type { BrowserAvailabilityVM, BrowserStateVM } from '~/lib/browser/types'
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
  const address = ref('')
  const editing = ref(false)
  let conn: BrowserConnection | null = null
  const surface = useBrowserSurface(() => conn)

  const tabs = computed(() => state.value?.tabs ?? [])
  const tab = computed(() => tabs.value.find(t => t.id === state.value?.activeTabId) ?? tabs.value[0])
  const blank = computed(() => !tab.value?.url || tab.value.url === 'about:blank')
  const takenOver = computed(() => !!state.value?.takenOver)
  const realChrome = computed(() => !!state.value?.realChrome)
  const recording = computed(() => !!state.value?.recording)
  const chromeAvailable = ref(false)

  async function refreshChrome() {
    try {
      chromeAvailable.value = (await browser.realChrome(session().meta.id)).available
    } catch { chromeAvailable.value = false }
  }

  // Moves the session's browser to the user's Chrome or back; the view reconnects to what runs now.
  async function switchChrome(on: boolean) {
    error.value = ''
    try {
      await browser.useRealChrome(session().meta.id, on)
      disconnect()
      connect()
      void refreshChrome()
    } catch (e) {
      error.value = errorText(e)
    }
  }

  async function toggleRecording() {
    error.value = ''
    try {
      await browser.record(session().meta.id, !recording.value)
    } catch (e) {
      error.value = errorText(e)
    }
  }

  async function connect(retryOpen = true) {
    disconnect()
    error.value = ''
    if (remote.value || !connection.version || !availability.value?.available) return
    const c = browser.open(session().meta.id, surface.viewportOption())
    conn = c
    c.onFrame(surface.render)
    c.onState((s) => {
      state.value = s
      if (!editing.value) address.value = tab.value?.url === 'about:blank' ? '' : tab.value?.url ?? ''
    })
    c.onError(m => (error.value = m))
    c.onConnectionChange(s => (link.value = s))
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
    conn?.close()
    conn = null
    state.value = null
    surface.clear()
  }

  let request = 0
  async function start() {
    const id = ++request
    disconnect()
    if (remote.value || !connection.version) return
    try {
      const available = await browser.availability()
      if (id !== request) return
      availability.value = available
      void connect()
      void refreshChrome()
    } catch (e) {
      error.value = errorText(e)
    }
  }
  onMounted(start)
  onBeforeUnmount(() => {
    request++
    disconnect()
  })
  watch([() => session().meta.id, () => connection.version], start)

  async function install() {
    installing.value = 0
    const id = request
    try {
      const handle = browser.install((got, total) => (installing.value = total ? got / total : 0))
      const available = await handle.done
      if (id !== request) return
      if (available) availability.value = available
      await connect()
    } catch (e) {
      if (id === request) error.value = errorText(e)
    } finally {
      installing.value = null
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
  async function clearData() {
    try {
      await browser.clearData(session().meta.id)
      return true
    } catch (e) {
      error.value = errorText(e)
    }
  }
  async function stopBrowser() {
    disconnect()
    try {
      await browser.close(session().meta.id)
    } catch (e) {
      error.value = errorText(e)
    }
    return true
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
    view: surface.view, navigation, switchChrome, toggleRecording, start, install, go, clearData, stopBrowser
  }
}

import { ref, shallowRef, watch, type Ref } from 'vue'
import { useOpenDeepLink } from '~/composables/navigation/useDeepLinks'
import { usePaneFullscreen } from '~/composables/panes/usePaneFullscreen'
import { useAppearance } from '~/composables/settings/useAppearance'
import { resolveArtifactLinkId, readArtifactDraft } from '~/lib/library/artifactAsk'
import { resolveArtifactThemeUrl } from '~/lib/library/artifactTheme'
import { useBrowserNavigation } from './useBrowserNavigation'
import { useBrowserSurface } from './useBrowserSurface'
import type { BrowserConnection, BrowserConnectionState, BrowserDock } from '~/lib/browser/connection'
import { errorText } from '~/lib/error'
import { useLibraryStore } from '~/stores/library.store'
import { useBrowserStore } from '~/stores/browser.store'
import { useSessionStore } from '~/stores/session.store'

/**
 * Bind navigation and rendering to one browser connection at a time.
 * @param error Pane notice shared with browser commands and installation.
 * @returns Live controls and operations to replace or release their connection.
 */
export function useBrowserStream(error: Ref<string>) {
  const browser = useBrowserStore()
  const library = useLibraryStore()
  const sessions = useSessionStore()
  const link = ref<BrowserConnectionState>('idle')
  let active: BrowserConnection | null = null
  let listeners: (() => void)[] = []
  const dock = shallowRef<BrowserDock>()
  const surface = useBrowserSurface(() => active, dock)
  const inspector = useBrowserSurface(() => active, dock, true)
  const { accept, controls } = useBrowserNavigation(() => active, surface.view.canvas)

  watch([link, () => controls.tab.value?.id, () => controls.tab.value?.url], () => surface.setCursor(), { flush: 'sync' })

  const { theme } = useAppearance()
  const openLink = useOpenDeepLink()
  const fullscreen = usePaneFullscreen()
  // Chat links, typed URLs and restored tabs can enter the viewer without a launch fragment.
  // The viewer removes the fragment via replaceState. Do not navigate again on that echo.
  let bound: string | undefined
  let attempted: string | undefined
  watch([
    link, theme, () => sessions.currentId, () => sessions.account?.server,
    () => controls.state.value?.sessionId, controls.realChrome,
    () => controls.tab.value?.id, () => controls.tab.value?.url, () => controls.tab.value?.loading,
    () => controls.tab.value?.title === '403 · Access required · Harness'
  ], async ([status, appearance, currentId, server, sessionId, realChrome, tabId, href, loading, denied], [, previousTheme], cleanup) => {
    const connection = active
    if (!connection || !tabId || status !== 'open' || realChrome || !sessionId || currentId !== sessionId
      || !server || !URL.canParse(server) || !href || !URL.canParse(href)) {
      bound = undefined
      return
    }
    const url = new URL(href)
    const id = resolveArtifactLinkId(href, server)
    if (!id) {
      if (!url.searchParams.has('launch')) attempted = undefined
      bound = undefined
      return
    }
    if (loading) return
    const viewer = JSON.stringify([sessionId, tabId, url.origin, url.pathname])
    // A pasted link or a restored tab may lack its per-artifact cookie. The RPC checks
    // access and supplies the destination. Never attach credentials to the tab URL.
    if (denied && attempted !== viewer) {
      attempted = viewer
      const launch = await library.openArtifact({ id }).catch(() => undefined)
      const tab = controls.tab.value
      if (active !== connection || link.value !== 'open' || controls.realChrome.value
        || tab?.id !== tabId || resolveArtifactLinkId(tab.url, server) !== id
        || sessions.currentId !== sessionId || sessions.account.server !== server) return
      if (launch) {
        connection.navigate(resolveArtifactThemeUrl(launch.url, theme.value, sessionId))
        return
      }
      // Without a grant, leave the server's access notice in place in the current theme.
    }
    if (!url.hash.startsWith('#harness-ask=')) {
      if (bound === viewer && appearance === previousTheme) return
      bound = viewer
      const target = resolveArtifactThemeUrl(href, appearance, sessionId)
      if (href !== target) connection.navigate(target)
      return
    }
    let current = true
    cleanup(() => {
      current = false
    })
    const draft = await readArtifactDraft(href, server, sessionId)
    if (!current || active !== connection || sessions.currentId !== sessionId || controls.tab.value?.id !== tabId) return
    bound = viewer
    connection.navigate(resolveArtifactThemeUrl(href, appearance, sessionId))
    if (!draft) return
    if (fullscreen.isFull(sessionId, 'browser')) fullscreen.leave(sessionId)
    await openLink(draft.editor
      ? { kind: 'session', id: draft.editor, prompt: draft.text }
      : { kind: 'new', prompt: draft.text, folder: '', folder_dropped: false })
  })

  function disconnect() {
    attempted = undefined
    bound = undefined
    for (const unsubscribe of listeners) unsubscribe()
    listeners = []
    active?.close()
    active = null
    link.value = 'idle'
    accept(null)
    surface.clear()
    inspector.clear()
    dock.value = undefined
  }

  async function connect(sessionId: string | undefined, retryOpen = true) {
    disconnect()
    error.value = ''
    if (sessionId === undefined) return
    let connection: BrowserConnection
    try {
      connection = browser.open(sessionId, surface.viewportOption())
    } catch (cause) {
      error.value = errorText(cause)
      return
    }
    active = connection
    listeners = [
      connection.onFrame((frame) => {
        if (frame.tabId === dock.value?.id) inspector.render(frame)
        else if (frame.tabId === connection.browser?.activeTabId) surface.render(frame)
      }),
      connection.onCursor((cursor, tab) => {
        if (tab === dock.value?.id) inspector.setCursor(cursor)
        else surface.setCursor(cursor)
      }),
      connection.onState((snapshot) => {
        if (dock.value?.id !== connection.dock?.id) inspector.clear()
        dock.value = connection.dock
        accept(snapshot)
      }),
      connection.onError(message => (error.value = message)),
      connection.onConnectionChange(state => (link.value = state))
    ]
    try {
      await connection.connect()
    } catch (cause) {
      if (active !== connection) return
      const message = errorText(cause)
      if (!retryOpen || !/not open/i.test(message)) {
        error.value = message
        return
      }
      try {
        await sessions.resume(sessionId)
      } catch (failure) {
        if (active === connection) error.value = errorText(failure)
        return
      }
      if (active === connection) await connect(sessionId, false)
    }
  }

  return { connect, disconnect, controls: { ...controls, view: surface.view, inspector: inspector.view, dock, link } }
}

import { ref, watch, type Ref } from 'vue'
import { useOpenDeepLink } from '~/composables/navigation/useDeepLinks'
import { usePaneFullscreen } from '~/composables/panes/usePaneFullscreen'
import { useAppearance } from '~/composables/settings/useAppearance'
import { isArtifactViewer, readArtifactDraft } from '~/lib/library/artifactAsk'
import { resolveArtifactThemeUrl } from '~/lib/library/artifactTheme'
import { useBrowserNavigation } from './useBrowserNavigation'
import { useBrowserSurface } from './useBrowserSurface'
import type { BrowserConnection, BrowserConnectionState } from '~/lib/browser/connection'
import { errorText } from '~/lib/error'
import { useBrowserStore } from '~/stores/browser.store'
import { useSessionStore } from '~/stores/session.store'

/**
 * Bind navigation and rendering to one browser connection at a time.
 * @param error Pane notice shared with browser commands and installation.
 * @returns Live controls and operations to replace or release their connection.
 */
export function useBrowserStream(error: Ref<string>) {
  const browser = useBrowserStore()
  const sessions = useSessionStore()
  const link = ref<BrowserConnectionState>('idle')
  let active: BrowserConnection | null = null
  let listeners: (() => void)[] = []
  const surface = useBrowserSurface(() => active)
  const { accept, controls } = useBrowserNavigation(() => active, surface.view.canvas)

  const { theme } = useAppearance()
  const openLink = useOpenDeepLink()
  const fullscreen = usePaneFullscreen()
  // Chat links, typed URLs and restored tabs can enter the viewer without a launch fragment.
  // The viewer removes the fragment via replaceState. Do not navigate again on that echo.
  let bound: string | undefined
  watch([
    link, theme, () => sessions.currentId, () => sessions.account?.server,
    () => controls.state.value?.sessionId, controls.realChrome,
    () => controls.tab.value?.id, () => controls.tab.value?.url, () => controls.tab.value?.loading
  ], async ([status, appearance, currentId, server, sessionId, realChrome, tabId, href, loading], [, previousTheme], cleanup) => {
    const connection = active
    if (!connection || status !== 'open' || realChrome || !sessionId || currentId !== sessionId
      || !server || !URL.canParse(server) || !href || !URL.canParse(href)) {
      bound = undefined
      return
    }
    const url = new URL(href)
    const base = new URL(server)
    if (url.origin !== base.origin || url.search || !isArtifactViewer(url.pathname)) {
      bound = undefined
      return
    }
    if (loading) return
    const viewer = JSON.stringify([sessionId, tabId, url.origin, url.pathname])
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
    bound = undefined
    for (const unsubscribe of listeners) unsubscribe()
    listeners = []
    active?.close()
    active = null
    link.value = 'idle'
    accept(null)
    surface.clear()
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
      connection.onFrame(surface.render),
      connection.onState(accept),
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

  return { connect, disconnect, controls: { ...controls, view: surface.view, link } }
}

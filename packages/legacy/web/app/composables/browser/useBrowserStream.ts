import { ref, watch, type Ref } from 'vue'
import { useOpenDeepLink } from '~/composables/navigation/useDeepLinks'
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
  watch(() => controls.tab.value?.url, async (href, _, cleanup) => {
    const sessionId = controls.state.value?.sessionId
    if (!active || !href?.includes('#harness-ask=') || controls.realChrome.value || !sessionId || sessions.currentId !== sessionId) return
    const connection = active
    const tabId = controls.tab.value?.id
    let current = true
    cleanup(() => {
      current = false
    })
    const draft = await readArtifactDraft(href, sessions.account.server, sessionId)
    if (!current || !draft || active !== connection || sessions.currentId !== sessionId || controls.tab.value?.id !== tabId) return
    connection.navigate(resolveArtifactThemeUrl(href, theme.value, sessionId))
    await openLink(draft.editor
      ? { kind: 'session', id: draft.editor, prompt: draft.text }
      : { kind: 'new', prompt: draft.text, folder: '', folder_dropped: false })
  })
  watch(theme, (next) => {
    const tab = controls.tab.value
    if (!active || link.value !== 'open' || !tab || tab.loading || controls.realChrome.value) return
    if (!URL.canParse(tab.url) || !URL.canParse(sessions.account?.server)) return
    const url = new URL(tab.url)
    const base = new URL(sessions.account.server)
    if (url.origin !== base.origin || url.search || !isArtifactViewer(url.pathname)) return
    active.navigate(resolveArtifactThemeUrl(tab.url, next, controls.state.value?.sessionId))
  })

  function disconnect() {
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

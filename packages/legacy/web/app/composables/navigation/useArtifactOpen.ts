import { useConnectionStore } from '~/stores/connection.store'
import { useLibraryStore } from '~/stores/library.store'
import { useBrowserStore } from '~/stores/browser.store'
import { openExternal } from '~~/modules/platform/desktop'
import { errorText } from '~/lib/library/types'
import { useAppearance } from '~/composables/settings/useAppearance'
import { resolveArtifactThemeUrl } from '~/lib/library/artifactTheme'
import { httpLink } from '~/composables/session/useSessionLinks'

/** @returns Browser availability and a server-authorized launch action for the current account. */
export function useArtifactOpen() {
  const store = useSessionStore()
  const connection = useConnectionStore()
  const library = useLibraryStore()
  const browser = useBrowserStore()
  const { theme } = useAppearance()
  const toast = useToast()
  const { openPane } = usePanes()

  const embedded = computed(() => {
    const s = store.current
    return !!s && !s.meta.remote && s.meta.engine === 'harness' && !!connection.version
  })

  async function openArtifact(id: string, target: 'auto' | 'external' = 'auto') {
    const source = connection.version
    const sessionId = store.current?.meta.id
    const current = () => source === connection.version && sessionId === store.current?.meta.id
    async function launch() {
      const { url } = await library.openArtifact({ id })
      const href = httpLink(url)
      if (!href) throw new Error(tt('Could not open artifact'))
      return href
    }

    try {
      let url = await launch()
      if (!current()) return
      if (target === 'auto' && embedded.value && sessionId) {
        try {
          await browser.openBrowser({ sessionId, url: resolveArtifactThemeUrl(url, theme.value, sessionId) })
          if (current()) openPane('browser')
          return
        } catch {
          if (!current()) return
          // The embedded browser may already have redeemed the single-use ticket.
          url = await launch()
        }
      }
      if (current()) await openExternal(resolveArtifactThemeUrl(url, theme.value))
    } catch (cause) {
      if (current()) toast.add({ title: errorText(cause), color: 'error' })
    }
  }

  return { embedded, openArtifact }
}

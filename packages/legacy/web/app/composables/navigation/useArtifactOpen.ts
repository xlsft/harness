import { useConnectionStore } from '~/stores/connection.store'
import { useLibraryStore } from '~/stores/library.store'
import { useBrowserStore } from '~/stores/browser.store'
// Opening an artifact: in the session's built-in browser when there is one to drive, so its links and scripts run
// there and the screen that opened it stays put (the artifact pane beside the catalog, the transcript beside the
// search); otherwise in the viewer on the Artifacts page, which needs no browser.
export function useArtifactOpen() {
  const store = useSessionStore()
  const connection = useConnectionStore()
  const library = useLibraryStore()
  const browser = useBrowserStore()
  const route = useRoute()
  const router = useRouter()
  const { openPane } = usePanes()

  const embedded = computed(() => {
    const s = store.current
    return !!s && !s.meta.remote && s.meta.engine === 'harness' && !!connection.version
  })

  async function showInViewer(id: string) {
    if (route.path === '/artifacts') await router.push({ query: { ...route.query, id } })
    else await router.push({ path: '/artifacts', query: { id } })
  }

  /** Opens an artifact and says where: in the browser pane, or the viewer when this device cannot drive one. */
  async function openArtifact(id: string): Promise<'browser' | 'viewer'> {
    if (embedded.value) {
      try {
        const session = store.current!.meta.id
        const source = connection.version
        const { url } = await library.openArtifact({ id })
        if (url && source === connection.version && session === store.current?.meta.id) {
          await browser.openBrowser({ sessionId: session, url })
          openPane('browser')
          return 'browser'
        }
      } catch {
        // An older server or no browser: the viewer still shows the artifact.
      }
    }
    await showInViewer(id)
    return 'viewer'
  }

  return { embedded, openArtifact }
}

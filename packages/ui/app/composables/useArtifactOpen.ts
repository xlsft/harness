// Opening an artifact: in the session's built-in browser when there is one to drive, so its links and scripts run
// there and the screen that opened it stays put (the artifact pane beside the catalog, the transcript beside the
// search); otherwise in the viewer on the Artifacts page, which needs no browser.
export function useArtifactOpen() {
  const store = useSessionStore()
  const route = useRoute()
  const router = useRouter()
  const { openPane } = usePanes()

  const embedded = computed(() => {
    const s = store.current
    return !!s && !s.meta.remote && s.meta.engine === 'harness' && !!store.transport
  })

  async function showInViewer(id: string) {
    if (route.path === '/artifacts') await router.push({ query: { ...route.query, id } })
    else await router.push({ path: '/artifacts', query: { id } })
  }

  /** Opens an artifact and says where: in the browser pane, or the viewer when this device cannot drive one. */
  async function openArtifact(id: string): Promise<'browser' | 'viewer'> {
    if (embedded.value) {
      try {
        const url = await store.transport!.library().artifactUrl(id)
        if (url) {
          await store.transport!.browser().openUrl(store.current!.meta.id, url)
          openPane('browser')
          return 'browser'
        }
      } catch {
        // No ticket or no browser: the viewer still shows the artifact.
      }
    }
    await showInViewer(id)
    return 'viewer'
  }

  return { embedded, openArtifact }
}

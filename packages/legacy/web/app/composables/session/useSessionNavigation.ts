import { computed } from 'vue'

/**
 * Let the mounted transcript synchronize its own session URL and pane selection.
 * @param destination Include the selected ID when entering from a shareable link.
 * @returns Transcript visibility, selection and navigation to a session or a new draft.
 */
export function useSessionNavigation(destination: 'root' | 'link' = 'root') {
  const route = useRoute()
  const store = useSessionStore()
  const inTranscript = computed(() => route.path === '/' && route.query.new !== '1')

  function showTranscript(id?: string) {
    if (inTranscript.value) return
    return navigateTo(id ? { path: '/', query: { session: id } } : { path: '/' })
  }

  function openSession(id: string) {
    store.open(id)
    return showTranscript(destination === 'link' ? id : undefined)
  }

  function newSession(cwd?: string) {
    return navigateTo({ path: '/', query: { new: '1', ...(cwd === undefined ? {} : { cwd }) } })
  }

  return { inTranscript, openSession, showTranscript, newSession }
}

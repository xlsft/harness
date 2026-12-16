import type { Project } from '~/lib/issues/types'
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { useSidebarControls } from './useSidebarControls'
import { useFolderProjects } from '~/composables/issues/useFolderProjects'
import { useSessionNavigation } from '~/composables/session/useSessionNavigation'
import { errorText } from '~/lib/error'
import type { SessionState } from '~/lib/session/types'
import { useConnectionStore } from '~/stores/connection.store'
import { tt } from '~~/modules/locales/runtime'

/**
 * Coordinate sidebar destinations and scope row commands to the connection that opened them.
 * @returns Shared visibility controls, folder links, active session and sidebar actions.
 */
export function useSidebarActions() {
  const store = useSessionStore()
  const connection = useConnectionStore()
  const { collapsed, sidebarOpen, overlay } = useSidebarControls()
  const { inTranscript, openSession, newSession } = useSessionNavigation()
  const { projects, links, resolveProject, bind, refresh } = useFolderProjects()
  const settings = useSettingsModal()
  const search = useSearch()
  const toast = useToast()
  const editor = shallowRef<{ project?: Project, seed?: string }>()
  const choosing = ref('')
  const row = ref<{ menu?: { session?: string, group?: string }, rename?: { id: string, title: string } }>({})
  const moreOpen = ref<boolean>(false)
  const selected = computed<string | undefined>(() => inTranscript.value ? store.currentId : undefined)

  const router = useRouter()
  const entry = shallowRef(router.options.history.state)
  onScopeDispose(router.afterEach(() => {
    entry.value = router.options.history.state
  }))
  const history = computed(() => [
    { label: tt('Back'), reverse: true, disabled: !entry.value.back, go: () => router.back() },
    { label: tt('Forward'), reverse: false, disabled: !entry.value.forward, go: () => router.forward() }
  ])

  function close() {
    moreOpen.value = false
    sidebarOpen.value = false
  }

  const actions = {
    close,
    setMenu(kind: 'session' | 'group', id: string, visible: boolean) {
      if (visible) row.value.menu = { [kind]: id }
      else if (row.value.menu?.[kind] === id) row.value.menu = undefined
    },
    toggle() {
      collapsed.value = !collapsed.value
      close()
    },
    navigate(to: string) {
      close()
      return navigateTo(to)
    },
    search() {
      close()
      search.openSearch()
    },
    settings(section?: string) {
      close()
      settings.open(section)
    },
    create(cwd?: string) {
      close()
      return newSession(cwd)
    },
    select(id: string) {
      close()
      return openSession(id)
    },
    async bindFolder(cwd: string, projectId: string) {
      try {
        await bind(cwd, projectId)
      } catch (cause) {
        toast.add({ title: tt('Could not link the folder'), description: errorText(cause), color: 'error' })
      }
    },
    startRename({ id, title }: SessionState['meta']) {
      row.value.rename = { id, title }
    },
    finishRename(save: boolean) {
      const draft = row.value.rename
      row.value.rename = undefined
      if (save && draft) store.quietly(store.rename(draft.id, draft.title))
    }
  }

  // A blur during the next render must never submit a previous server's title.
  watch(() => connection.version, () => {
    editor.value = undefined
    choosing.value = ''
    row.value = {}
  }, { flush: 'sync' })

  return {
    actions, history, editor, choosing, row, selected, moreOpen, collapsed, open: sidebarOpen, desktop: !overlay,
    onSettings: settings.isOpen, projects, links, resolveProject, refreshProjects: refresh
  }
}

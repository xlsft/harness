import { computed, watch } from 'vue'
import { usePaneFullscreen } from './usePaneFullscreen'
import { isDesktop } from '~~/modules/platform/desktop'
import type { PaneName } from '~/lib/panes/registry'
import { loadPaneSelections, savePaneSelection } from '~/lib/panes/storage'

export type { PaneName } from '~/lib/panes/registry'

function usePaneSelection() {
  const store = useSessionStore()
  const fullscreen = usePaneFullscreen()

  // Phones open panes on demand only (they cover the transcript); desktop shows session details by default.
  const desktop = useState('layout-desktop', () => import.meta.client ? isDesktop() || window.matchMedia('(min-width: 1024px)').matches : true)

  // Open panes per session (each session keeps its own set), remembered in this browser.
  const bySession = useState<Record<string, PaneName[]>>('panes-by-session', loadPaneSelections)
  const sid = computed(() => store.currentId || '_')

  const panes = computed<PaneName[]>(() => bySession.value[sid.value] ?? (desktop.value ? ['details'] : []))

  function save(names: string[]) {
    const next = savePaneSelection(sid.value, names)
    // A close followed by a reopen in the same tick must still leave full screen.
    if (panes.value.some(p => !next.includes(p) && fullscreen.isFull(sid.value, p))) {
      fullscreen.leave(sid.value)
    }
    bySession.value = { ...bySession.value, [sid.value]: next }
  }

  return { panes, save }
}

/** Owns session navigation and one-shot pane links for the session page. */
export function usePaneRoute() {
  const store = useSessionStore()
  const route = useRoute()
  const router = useRouter()
  const { panes, save } = usePaneSelection()

  // Only a change in the requested session can override a sidebar selection.
  watch([() => store.ready, () => route.query.session, () => route.query.new], ([ready, requested, composing]) => {
    if (!ready || composing === '1') return
    const id = typeof requested === 'string' && store.sessions[requested] ? requested : store.defaultSessionId
    if (id && store.currentId !== id) store.open(id)
  }, { immediate: true })

  // Select the session first, then consume its link and update the URL in one navigation.
  // A pending router.replace must not apply the same link to a second session.
  let consumed: typeof route.query | undefined
  watch([() => route.query, () => store.currentId, () => store.ready], ([query, id, ready], [, previousId]) => {
    if (!ready || !id || route.path !== '/' || query.new === '1') return
    const raw = query.panes ?? query.pane
    if (typeof raw === 'string') {
      if (consumed !== query) {
        consumed = query
        save(raw === 'none' ? [] : raw.split(','))
      }
      const { panes: _panes, pane: _pane, ...rest } = query
      void router.replace({ query: { ...rest, session: id } })
    } else if (query.session !== id) {
      const destination = { query: { ...query, session: id } }
      // Give the initial transcript a stable address before recording subsequent selections.
      if (previousId && previousId !== id && query.session === previousId && store.sessions[previousId]) {
        void router.push(destination)
      } else {
        void router.replace(destination)
      }
    }
  }, { immediate: true })

  return panes
}

/** Access the current session's panes without subscribing to navigation events. */
export function usePanes() {
  const route = useRoute()
  const router = useRouter()
  const { panes, save } = usePaneSelection()
  const menu = computed(() => typeof route.query.menu === 'string' ? route.query.menu : '')

  function setPanes(next: PaneName[]) {
    save(next)
    if (route.query.menu) {
      const { menu: _menu, ...query } = route.query
      void router.replace({ query })
    }
  }

  const isOpen = (p: PaneName) => panes.value.includes(p)
  const openPane = (p: PaneName) => {
    if (!isOpen(p)) setPanes([...panes.value, p])
  }
  const closePane = (p: PaneName) => setPanes(panes.value.filter(x => x !== p))
  const togglePane = (p: PaneName) => isOpen(p) ? closePane(p) : openPane(p)

  return { panes, menu, isOpen, openPane, closePane, togglePane }
}

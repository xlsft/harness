// Which right panes are open, per session (each session keeps its own set, remembered in this browser).
// Several panes can be open at once; session details is always the first column. An old ?panes= / ?pane=
// link is applied once to the session it opens.
// `?menu=<name>` opens a pane's menu on load (used to reach the menu states of the artboards).
import { computed, watch } from 'vue'
import { usePaneFullscreen } from './usePaneFullscreen'
import { isDesktop } from '~~/modules/platform/desktop'

import { isPane, type PaneName } from '~/lib/panes/registry'

export type { PaneName } from '~/lib/panes/registry'

// Details is the narrow summary column: it stays next to the transcript, before the other panes, whatever the
// opening order.
function normalize(list: PaneName[]): PaneName[] {
  const uniq = [...new Set(list)]
  return uniq.includes('details') ? ['details', ...uniq.filter(p => p !== 'details')] : uniq
}

const STORAGE_KEY = 'harness-panes'

function loadAll(): Record<string, PaneName[]> {
  if (!import.meta.client) return {}
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, string[]>
    return Object.fromEntries(Object.entries(raw).map(([id, list]) => [id, normalize(list.filter(isPane))]))
  } catch {
    return {}
  }
}

function saveAll(all: Record<string, PaneName[]>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all))
  } catch {
    // Storage unavailable: panes reset on reload.
  }
}

function usePaneSelection() {
  const store = useSessionStore()
  const fullscreen = usePaneFullscreen()

  // Phones open panes on demand only (they cover the transcript); desktop shows session details by default.
  const desktop = useState('layout-desktop', () => import.meta.client ? isDesktop() || window.matchMedia('(min-width: 1024px)').matches : true)

  // Open panes per session (each session keeps its own set), remembered in this browser.
  const bySession = useState<Record<string, PaneName[]>>('panes-by-session', loadAll)
  const sid = computed(() => store.currentId || '_')

  const panes = computed<PaneName[]>(() => bySession.value[sid.value] ?? (desktop.value ? ['details'] : []))

  function save(next: PaneName[]) {
    // A close followed by a reopen in the same tick must still leave full screen.
    if (panes.value.some(p => !next.includes(p) && fullscreen.isFull(sid.value, p))) {
      fullscreen.leave(sid.value)
    }
    bySession.value = { ...bySession.value, [sid.value]: normalize(next) }
    saveAll(bySession.value)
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
        save(raw === 'none' ? [] : raw.split(',').filter(isPane))
      }
      const { panes: _panes, pane: _pane, ...rest } = query
      void router.replace({ query: { ...rest, session: id } })
    } else if (previousId !== undefined && previousId !== id && query.session !== id) {
      void router.replace({ query: { ...query, session: id } })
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

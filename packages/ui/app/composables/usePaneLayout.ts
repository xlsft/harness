import { computed, watch, type ComputedRef } from 'vue'
import { usePaneDrag } from './usePaneDrag'
import { usePaneRoute, usePanes } from './usePanes'
import type { PaneName } from '~/lib/panes/registry'
import { fitToWidth, movePane, panesOf, placeNew, reconcile, type DropRegion, type LayoutNode } from '~/lib/panes/layout'

export type { PaneDrag } from './usePaneDrag'

const STORAGE_KEY = 'harness-pane-layouts'

// Arrangements per session id.
function loadAll(): Record<string, LayoutNode> {
  if (!import.meta.client) return {}
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, LayoutNode>
  } catch {
    return {}
  }
}

function saveAll(all: Record<string, LayoutNode>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all))
  } catch {
    // Storage unavailable (private mode): the arrangement just is not remembered.
  }
}

function createPaneLayout(panes: ComputedRef<PaneName[]>) {
  const store = useSessionStore()
  const all = useState<Record<string, LayoutNode>>('pane-layouts', loadAll)
  const sid = computed(() => store.currentId || '_')
  // This session's arrangement (each session keeps its own).
  const stored = computed<LayoutNode | null>({
    get: () => all.value[sid.value] ?? null,
    set: (t) => {
      const next = Object.fromEntries(Object.entries(all.value).filter(([id]) => id !== sid.value))
      if (t) next[sid.value] = t
      all.value = next
      saveAll(next)
    }
  })
  // Width of the pane area (measured by the page); 0 until known.
  const width = useState<number>('pane-area-width', () => 0)

  // The full arrangement of the open panes, and what fits the pane area right now.
  const arranged = computed(() => reconcile(stored.value, panes.value))
  const tree = computed(() => fitToWidth(arranged.value, width.value))

  function move(src: PaneName, target: PaneName, region: DropRegion) {
    stored.value = movePane(arranged.value, src, target, region)
  }

  const { drag, startDrag } = usePaneDrag(sid, move)
  return { stored, layout: { tree, drag, move, startDrag, width } }
}

/** Read and manipulate the shared layout without registering page effects. */
export function usePaneLayout() {
  return createPaneLayout(usePanes().panes).layout
}

/** Install the route and layout observers once, in the page that owns the pane area. */
export function usePaneWorkspace() {
  const panes = usePaneRoute()
  const { stored, layout } = createPaneLayout(panes)

  // Assign a new pane its initial position once. Width changes only affect what fits.
  watch(panes, (open) => {
    const known = new Set(panesOf(stored.value))
    const added = open.filter(p => !known.has(p))
    if (!added.length) return
    let tree = reconcile(stored.value, open.filter(p => known.has(p)))
    for (const pane of added) tree = placeNew(tree, pane, layout.width.value)
    stored.value = tree
  }, { immediate: true })

  return { panes, tree: layout.tree, width: layout.width }
}

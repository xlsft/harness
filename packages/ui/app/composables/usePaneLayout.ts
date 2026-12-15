import { computed, watch, type ComputedRef } from 'vue'
import { usePaneRoute, usePanes } from './usePanes'
import type { PaneName } from '~/lib/panes/registry'
import { fitToWidth, movePane, panesOf, placeNew, reconcile, regionAt, type DropRegion, type LayoutNode } from '~/lib/panes/layout'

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

export interface PaneDrag {
  src: PaneName
  target: PaneName | null
  region: DropRegion | null
}

// Pointer travel before a press on a pane header turns into a drag.
const DRAG_THRESHOLD = 5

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
  const drag = useState<PaneDrag | null>('pane-drag', () => null)
  // Width of the pane area (measured by the page); 0 until known.
  const width = useState<number>('pane-area-width', () => 0)

  // The full arrangement of the open panes, and what fits the pane area right now.
  const arranged = computed(() => reconcile(stored.value, panes.value))
  const tree = computed(() => fitToWidth(arranged.value, width.value))

  function move(src: PaneName, target: PaneName, region: DropRegion) {
    stored.value = movePane(arranged.value, src, target, region)
  }

  // Pointer-driven drag (works for mouse, pen and touch): panes are found under the pointer by their
  // data-pane attribute, so no per-pane listeners are needed while dragging.
  function startDrag(src: PaneName, down: PointerEvent) {
    const x0 = down.clientX
    const y0 = down.clientY
    // From the press, not from the first move: a selection starts on the press and grows with the drag.
    const noSelect = (e: Event) => e.preventDefault()
    document.addEventListener('selectstart', noSelect)
    const onMove = (e: PointerEvent) => {
      if (!drag.value) {
        if (Math.hypot(e.clientX - x0, e.clientY - y0) < DRAG_THRESHOLD) return
        drag.value = { src, target: null, region: null }
        document.body.style.cursor = 'grabbing'
        document.body.style.userSelect = 'none'
        document.body.style.setProperty('-webkit-user-select', 'none')
        window.getSelection()?.removeAllRanges()
      }
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-pane]')
      const target = el?.dataset.pane as PaneName | undefined
      drag.value = target && target !== src
        ? { src, target, region: regionAt(el!.getBoundingClientRect(), e.clientX, e.clientY) }
        : { src, target: null, region: null }
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      const d = drag.value
      if (d?.target && d.region) move(d.src, d.target, d.region)
      drag.value = null
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      document.body.style.removeProperty('-webkit-user-select')
      document.removeEventListener('selectstart', noSelect)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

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

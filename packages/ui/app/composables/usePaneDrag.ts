import { computed, onScopeDispose, watch, type Ref } from 'vue'
import { regionAt, type DropRegion } from '~/lib/panes/layout'
import { isPane, type PaneName } from '~/lib/panes/registry'

/** The moving pane and the drop preview shared by all visible hosts. */
export interface PaneDrag {
  src: PaneName
  target: PaneName | null
  region: DropRegion | null
}

const DRAG_THRESHOLD_PX = 5
const DRAG_STYLES = { 'cursor': 'grabbing', 'user-select': 'none', '-webkit-user-select': 'none' }

function applyDragStyles() {
  const style = document.body.style
  // WebKit can alias the prefixed property. Read both before writing either.
  const original = Object.keys(DRAG_STYLES).map(name => ({
    name, value: style.getPropertyValue(name), priority: style.getPropertyPriority(name)
  }))
  for (const [name, value] of Object.entries(DRAG_STYLES)) style.setProperty(name, value)
  return () => {
    for (const { name, value, priority } of original) style.setProperty(name, value, priority)
  }
}

function resolvePreview(src: PaneName, { clientX, clientY }: PointerEvent): PaneDrag {
  const host = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-pane]')
  const target = host?.dataset.pane
  if (!host || !target || target === src || !isPane(target)) return { src, target: null, region: null }
  return { src, target, region: regionAt(host.getBoundingClientRect(), clientX, clientY) }
}

/**
 * Own a single pointer gesture from header press through release or cancellation.
 * @param sessionId Cancel the gesture when the active workspace changes.
 * @param move Commit a valid drop to the layout.
 * @returns The shared preview and a press handler for each pane header.
 */
export function usePaneDrag(sessionId: Ref<string>, move: (src: PaneName, target: PaneName, region: DropRegion) => void) {
  const gesture = useState<{ preview?: PaneDrag } | null>('pane-drag', () => null)
  const drag = computed<PaneDrag | null>(() => gesture.value?.preview ?? null)
  let cancel: (() => void) | undefined
  onScopeDispose(() => cancel?.())

  function startDrag(src: PaneName, down: PointerEvent) {
    if (gesture.value || down.button !== 0) return
    gesture.value = {}
    const { pointerId, clientX, clientY } = down
    const listeners = new AbortController()
    const { signal } = listeners
    let restoreStyles: (() => void) | undefined

    function cleanup() {
      listeners.abort()
      stopWatching()
      restoreStyles?.()
      cancel = undefined
      gesture.value = null
    }

    function onMove(event: PointerEvent) {
      if (event.pointerId !== pointerId || !gesture.value) return
      if (!gesture.value.preview) {
        if (Math.hypot(event.clientX - clientX, event.clientY - clientY) < DRAG_THRESHOLD_PX) return
        restoreStyles = applyDragStyles()
        window.getSelection()?.removeAllRanges()
      }
      gesture.value.preview = resolvePreview(src, event)
    }

    function finish(event: PointerEvent) {
      if (event.pointerId !== pointerId) return
      const drop = event.type === 'pointerup' ? drag.value : null
      cleanup()
      if (drop?.target && drop.region) move(src, drop.target, drop.region)
    }

    cancel = cleanup
    const stopWatching = watch(sessionId, cleanup, { flush: 'sync' })
    // Selection starts on press, before the drag threshold is crossed.
    document.addEventListener('selectstart', event => event.preventDefault(), { signal })
    window.addEventListener('pointermove', onMove, { signal })
    window.addEventListener('pointerup', finish, { signal })
    window.addEventListener('pointercancel', finish, { signal })
    window.addEventListener('blur', cleanup, { signal })
  }

  return { drag, startDrag }
}

import { onBeforeUnmount, ref, type Ref } from 'vue'
import { useBrowserViewport } from './useBrowserViewport'
import type { BrowserConnection, BrowserDock } from '~/lib/browser/connection'
import { modifierMask, type BrowserFrame } from '~/lib/browser/state'

// Chromium accepts wheel distances in CSS pixels even when the host reports lines.
const WHEEL_LINE_PX = 16

/**
 * Paint and dispatch input for one independent Chrome surface.
 * @param connection Current live browser connection.
 * @param dock Geometry of the inspected page within DevTools.
 * @param inspector Route input to the DevTools session.
 * @returns Surface controls and canvas bindings.
 */
export function useBrowserSurface(
  connection: () => BrowserConnection | null,
  dock?: Readonly<Ref<BrowserDock | undefined>>,
  inspector = false
) {
  function resolveTargetTab() {
    return inspector ? dock?.value?.id : undefined
  }

  const frame = ref<Pick<BrowserFrame, 'width' | 'height'> | null>(null)
  const { point, checkFrame, cancelResize, viewportOption, view } = useBrowserViewport(connection, frame, dock)
  const { canvas } = view
  let drawing: symbol | undefined
  let pendingMove: MouseEvent | undefined
  let moveRequest: number | undefined
  let latest: BrowserFrame | null = null

  function render(incoming: BrowserFrame) {
    if (!dock?.value) checkFrame(incoming)
    latest = incoming
    void draw()
  }

  function setCursor(cursor = '') {
    if (canvas.value) canvas.value.style.cursor = cursor
  }

  function clear() {
    setCursor()
    frame.value = null
    latest = null
    drawing = undefined
    if (moveRequest !== undefined) cancelAnimationFrame(moveRequest)
    moveRequest = undefined
    pendingMove = undefined
    cancelResize()
  }

  async function draw() {
    if (drawing) return
    // A decoder cannot be cancelled. Each connection can start its own loop immediately.
    const current = Symbol()
    drawing = current
    while (drawing === current && latest) {
      const f = latest
      latest = null
      let bitmap: ImageBitmap | undefined
      try {
        bitmap = await createImageBitmap(new Blob([f.data], { type: f.mime || 'image/jpeg' }))
        if (drawing !== current) return
        const c = canvas.value
        if (c) {
          if (c.width !== bitmap.width || c.height !== bitmap.height) {
            c.width = bitmap.width
            c.height = bitmap.height
          }
          const renderer = c.getContext('bitmaprenderer')
          if (renderer) renderer.transferFromImageBitmap(bitmap)
          else c.getContext('2d')?.drawImage(bitmap, 0, 0)
        }
        if (frame.value?.width !== f.width || frame.value.height !== f.height) {
          frame.value = { width: f.width, height: f.height }
        }
      } catch {
        // A broken frame is replaced by the next one.
      } finally {
        bitmap?.close()
      }
    }
    if (drawing === current) drawing = undefined
  }

  onBeforeUnmount(clear)

  const BUTTONS = ['left', 'middle', 'right'] as const
  function mouse(event: 'down' | 'up', e: MouseEvent) {
    const p = point(e)
    if (!p) return
    if (event === 'down') canvas.value?.focus()
    connection()?.mouse({ tab: resolveTargetTab(), event, ...p, button: BUTTONS[e.button] ?? 'left', clickCount: e.detail || 1, modifiers: modifierMask(e) })
  }
  function onMove(event: MouseEvent) {
    pendingMove = event
    if (moveRequest !== undefined) return
    moveRequest = requestAnimationFrame(() => {
      moveRequest = undefined
      const e = pendingMove
      pendingMove = undefined
      if (!e) return
      const p = point(e)
      if (p) connection()?.mouse({ tab: resolveTargetTab(), event: 'move', ...p, button: e.buttons & 1 ? 'left' : 'none', modifiers: modifierMask(e) })
    })
  }
  function onWheel(e: WheelEvent) {
    const p = point(e)
    const size = frame.value
    if (!p || !size) return
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE_PX : 1
    const page = e.deltaMode === WheelEvent.DOM_DELTA_PAGE
    const deltaX = e.deltaX * (page ? size.width : unit)
    const deltaY = e.deltaY * (page ? size.height : unit)
    connection()?.mouse({ tab: resolveTargetTab(), event: 'wheel', ...p, deltaX, deltaY, modifiers: modifierMask(e) })
  }
  function onKey(event: 'down' | 'up', e: KeyboardEvent) {
    // ⌘ shortcuts stay with the app, except paste (the paste event sends the text).
    if (e.metaKey) return
    e.preventDefault()
    connection()?.key({ tab: resolveTargetTab(), event, key: e.key, code: e.code, text: event === 'down' && e.key.length === 1 ? e.key : undefined, keyCode: e.keyCode, modifiers: modifierMask(e) })
  }
  function onPaste(e: ClipboardEvent) {
    const text = e.clipboardData?.getData('text')
    if (text) connection()?.paste(text, resolveTargetTab())
  }

  return {
    render, clear, setCursor, viewportOption,
    view: { ...view, frame, mouse, onMove, onWheel, onKey, onPaste }
  }
}

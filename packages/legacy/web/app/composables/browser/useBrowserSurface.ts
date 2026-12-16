import { onBeforeUnmount, ref } from 'vue'
import { useBrowserViewport } from './useBrowserViewport'
import type { BrowserConnection } from '~/lib/browser/connection'
import { modifierMask, type BrowserFrame } from '~/lib/browser/state'

/** Owns screencast rendering and input dispatch for a browser surface. */
export function useBrowserSurface(connection: () => BrowserConnection | null) {
  const frame = ref<Pick<BrowserFrame, 'width' | 'height'> | null>(null)
  const { point, checkFrame, cancelResize, viewportOption, view } = useBrowserViewport(connection, frame)
  const { canvas } = view
  let drawing: symbol | undefined
  let moveRequest: number | undefined
  let latest: BrowserFrame | null = null

  function render(incoming: BrowserFrame) {
    checkFrame(incoming)
    latest = incoming
    void draw()
  }

  function clear() {
    frame.value = null
    latest = null
    drawing = undefined
    if (moveRequest !== undefined) cancelAnimationFrame(moveRequest)
    moveRequest = undefined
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
          c.getContext('2d')?.drawImage(bitmap, 0, 0)
        }
        frame.value = { width: f.width, height: f.height }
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
    connection()?.mouse({ event, ...p, button: BUTTONS[e.button] ?? 'left', clickCount: e.detail || 1, modifiers: modifierMask(e) })
  }
  function onMove(e: MouseEvent) {
    if (moveRequest !== undefined) return
    moveRequest = requestAnimationFrame(() => {
      moveRequest = undefined
      const p = point(e)
      if (p) connection()?.mouse({ event: 'move', ...p, button: e.buttons & 1 ? 'left' : 'none', modifiers: modifierMask(e) })
    })
  }
  function onWheel(e: WheelEvent) {
    const p = point(e)
    if (p) connection()?.mouse({ event: 'wheel', ...p, deltaX: e.deltaX, deltaY: e.deltaY, modifiers: modifierMask(e) })
  }
  function onKey(event: 'down' | 'up', e: KeyboardEvent) {
    // ⌘ shortcuts stay with the app, except paste (the paste event sends the text).
    if (e.metaKey) return
    e.preventDefault()
    connection()?.key({ event, key: e.key, code: e.code, text: event === 'down' && e.key.length === 1 ? e.key : undefined, keyCode: e.keyCode, modifiers: modifierMask(e) })
  }
  function onPaste(e: ClipboardEvent) {
    const text = e.clipboardData?.getData('text')
    if (text) connection()?.paste(text)
  }

  return {
    render, clear, viewportOption,
    view: { ...view, frame, mouse, onMove, onWheel, onKey, onPaste }
  }
}

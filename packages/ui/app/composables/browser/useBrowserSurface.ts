import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { BrowserConnection } from '~/lib/browser/connection'
import { modifierMask, type BrowserFrame, type ViewportPreset } from '~/lib/browser/state'

/** Owns screencast rendering, viewport sizing and input translation for a browser surface. */
export function useBrowserSurface(connection: () => BrowserConnection | null) {
  const canvas = ref<HTMLCanvasElement | null>(null)
  const stage = ref<HTMLElement | null>(null)
  const frame = ref<Pick<BrowserFrame, 'width' | 'height'> | null>(null)
  let drawing: symbol | undefined
  let moveRequest: number | undefined
  let resizeTimer: ReturnType<typeof setTimeout> | undefined
  let latest: BrowserFrame | null = null

  function render(incoming: BrowserFrame) {
    latest = incoming
    void draw()
  }

  function clear() {
    frame.value = null
    latest = null
    drawing = undefined
    if (moveRequest !== undefined) cancelAnimationFrame(moveRequest)
    moveRequest = undefined
    clearTimeout(resizeTimer)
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

  // The page drawn inside the stage, keeping its proportions.
  const stageSize = ref({ width: 0, height: 0 })
  const drawn = computed(() => {
    const f = frame.value
    const { width, height } = stageSize.value
    if (!f || !width || !height) return { width: 0, height: 0 }
    const scale = Math.min(1, width / f.width, height / f.height)
    return { width: f.width * scale, height: f.height * scale }
  })

  const preset = ref<ViewportPreset>('custom')
  function fitSize() {
    return { width: Math.max(320, Math.round(stageSize.value.width)), height: Math.max(240, Math.round(stageSize.value.height)) }
  }
  // The display's device pixel ratio, capped at what the browser surface carries: the screencast asks Chrome for
  // frames at this scale, so the canvas is 1:1 on the screen instead of being upscaled by the compositor.
  function pixelRatio() {
    return Math.min(3, Math.max(1, window.devicePixelRatio || 1))
  }
  function viewportOption() {
    if (preset.value !== 'custom') return { viewport: { preset: preset.value } }
    const s = fitSize()
    return s.width > 320 ? { viewport: { preset: 'custom' as const, ...s, deviceScaleFactor: pixelRatio() } } : {}
  }
  function pickViewport(p: ViewportPreset) {
    clearTimeout(resizeTimer)
    preset.value = p
    if (p === 'custom') {
      const s = fitSize()
      connection()?.setViewport('custom', s.width, s.height, pixelRatio())
    } else connection()?.setViewport(p)
  }
  let observer: ResizeObserver | null = null
  let dprQuery: MediaQueryList | null = null
  // A window moved to another display has a new ratio: ask for its frames and watch the next display too.
  function onPixelRatio() {
    watchPixelRatio()
    if (preset.value !== 'custom') return
    const s = fitSize()
    connection()?.setViewport('custom', s.width, s.height, pixelRatio())
  }
  function watchPixelRatio() {
    dprQuery?.removeEventListener('change', onPixelRatio)
    dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    dprQuery.addEventListener('change', onPixelRatio)
  }
  onMounted(() => {
    watchPixelRatio()
    observer = new ResizeObserver(([e]) => {
      if (!e) return
      stageSize.value = { width: e.contentRect.width, height: e.contentRect.height }
      if (preset.value !== 'custom') return
      if (resizeTimer) clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        const s = fitSize()
        connection()?.setViewport('custom', s.width, s.height, pixelRatio())
      }, 200)
    })
    if (stage.value) observer.observe(stage.value)
  })
  onBeforeUnmount(() => {
    dprQuery?.removeEventListener('change', onPixelRatio)
    observer?.disconnect()
    clear()
  })

  function point(e: MouseEvent) {
    const f = frame.value
    const r = canvas.value?.getBoundingClientRect()
    if (!f || !r?.width || !r.height) return null
    return { x: ((e.clientX - r.left) / r.width) * f.width, y: ((e.clientY - r.top) / r.height) * f.height }
  }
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
    view: { canvas, stage, frame, drawn, preset, pickViewport, mouse, onMove, onWheel, onKey, onPaste }
  }
}

import type { SimulatorInputVM } from '~~/modules/rpc/runtime/types'

const INPUT_BATCH_MS = 150
const SWIPE_DISTANCE_PX = 6
const LONG_PRESS_MS = 500
const SWIPE_MIN_MS = 100
const SWIPE_MAX_MS = 2000
const NAMED_KEYS: Record<string, string> = {
  Enter: 'return', Backspace: 'delete', Delete: 'forward_delete', Tab: 'tab', Escape: 'escape',
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Home: 'home', End: 'end', PageUp: 'page_up', PageDown: 'page_down'
}

/**
 * Translate screen events into commands for one simulator stream.
 * @param screen Resolve the displayed image while the stream has a frame.
 * @param send Submit a command through the active device owner.
 * @returns Screen handlers and a reset that discards partial input on detach.
 */
export function createSimulatorInput(screen: () => HTMLImageElement | null | undefined, send: (input: SimulatorInputVM) => Promise<void>) {
  let press: { pointerId: number, x: number, y: number, t: number, px: number, py: number } | undefined
  let text = ''
  let flushTimer: ReturnType<typeof setTimeout> | undefined

  function clearInput() {
    clearTimeout(flushTimer)
    text = ''
    press = undefined
  }

  // Pointer → tap, long press or swipe, as fractions of the frame.
  function fraction(e: PointerEvent, image: HTMLImageElement) {
    const r = image.getBoundingClientRect()
    return { x: Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1), y: Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1) }
  }
  function onDown(e: PointerEvent) {
    const image = screen()
    if (press || e.button !== 0 || !image) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    const p = fraction(e, image)
    press = { pointerId: e.pointerId, ...p, t: performance.now(), px: e.clientX, py: e.clientY }
  }
  function cancel(e: PointerEvent) {
    if (press?.pointerId === e.pointerId) press = undefined
  }
  function onUp(e: PointerEvent) {
    const image = screen()
    if (!press || press.pointerId !== e.pointerId) return
    const start = press
    press = undefined
    if (!image) return
    const held = Math.round(performance.now() - start.t)
    const end = fraction(e, image)
    if (Math.hypot(e.clientX - start.px, e.clientY - start.py) < SWIPE_DISTANCE_PX) {
      send({ kind: 'tap', x: start.x, y: start.y, durationMs: held > LONG_PRESS_MS ? held : 0 })
    } else {
      send({ kind: 'swipe', fromX: start.x, fromY: start.y, toX: end.x, toY: end.y, durationMs: Math.min(Math.max(held, SWIPE_MIN_MS), SWIPE_MAX_MS) })
    }
  }

  // Keys while the frame has focus: characters are batched into one text input, named keys and shortcuts go as keys.
  function flush() {
    clearTimeout(flushTimer)
    if (text) void send({ kind: 'text', text })
    text = ''
  }
  function onKey(e: KeyboardEvent) {
    if (!screen() || e.isComposing) return
    const mods = [e.ctrlKey && 'ctrl', e.altKey && 'alt', e.metaKey && 'cmd'].filter(Boolean) as string[]
    if (NAMED_KEYS[e.key] || mods.length) {
      const key = NAMED_KEYS[e.key] ?? (e.key.length === 1 ? e.key.toLowerCase() : '')
      if (!key) return
      e.preventDefault()
      flush()
      send({ kind: 'keys', keys: [...mods, ...(e.shiftKey && mods.length ? ['shift'] : []), key].join('+') })
      return
    }
    if (e.key.length !== 1) return
    e.preventDefault()
    text += e.key
    clearTimeout(flushTimer)
    flushTimer = setTimeout(flush, INPUT_BATCH_MS)
  }

  return {
    reset: clearInput, down: onDown, up: onUp, cancel, key: onKey,
    button: (button: 'home' | 'lock') => send({ kind: 'button', button })
  }
}

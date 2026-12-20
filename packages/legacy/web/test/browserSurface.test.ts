// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useBrowserSurface } from '~/composables/browser/useBrowserSurface'
import type { BrowserFrame } from '~/lib/browser/types'
import { MockBrowserApi } from '~~/test/fixtures/workspace/browser'

const frame: BrowserFrame = {
  width: 640, height: 480, scrollX: 0, scrollY: 0, scale: 1, tabId: 'one',
  seq: 1, timestamp: 0, mime: 'image/jpeg', data: new Uint8Array()
}

function surface(transfer?: (bitmap: ImageBitmap) => void, inspector = false) {
  const connection = new MockBrowserApi().open('one')
  const draw = vi.fn()
  const decode = vi.fn()
  let resize!: (width?: number) => void
  vi.stubGlobal('createImageBitmap', decode)
  const ratio = new EventTarget()
  vi.stubGlobal('matchMedia', () => ratio)
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: (entries: { contentRect: { width: number, height: number } }[]) => void) {
      resize = (width = 400) => callback([{ contentRect: { width, height: 300 } }])
    }

    observe() {}
    disconnect() {}
  })
  let screen!: ReturnType<typeof useBrowserSurface>
  const wrapper = mount(defineComponent({
    setup() {
      const dock = inspector ? ref({ id: 'tools', x: 0, y: 0, width: 400, height: 480, outerWidth: 640, outerHeight: 480 }) : undefined
      screen = useBrowserSurface(() => connection, dock, inspector)
      return () => h('div', { ref: screen.view.stage }, h('canvas', { ref: screen.view.canvas }))
    }
  }))
  const canvas = screen.view.canvas.value!
  Object.defineProperty(canvas, 'getContext', {
    value: (type: string) => {
      if (type === '2d') return { drawImage: draw }
      if (type === 'bitmaprenderer' && transfer) return { transferFromImageBitmap: transfer }
    }
  })
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 320, 240))
  return { connection, draw, decode, resize, ratio, screen, wrapper }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('browser surface', () => {
  it('applies the page cursor without a new frame and clears it on disconnect', () => {
    const { screen, wrapper } = surface()
    const canvas = screen.view.canvas.value!
    screen.setCursor('pointer')
    expect(canvas.style.cursor).toBe('pointer')
    screen.clear()
    expect(canvas.style.cursor).toBe('')
    wrapper.unmount()
  })

  it('transfers the decoded frame directly when the canvas supports bitmap rendering', async () => {
    const transfer = vi.fn()
    const { draw, decode, screen, wrapper } = surface(transfer)
    const bitmap = { width: 640, height: 480, close: vi.fn() }
    decode.mockResolvedValue(bitmap)
    screen.render(frame)
    await flushPromises()
    expect(transfer).toHaveBeenCalledWith(bitmap)
    expect(draw).not.toHaveBeenCalled()
    expect(screen.view.frame.value?.height).toBe(480)
    wrapper.unmount()
  })

  it('disposes an old bitmap without painting it over the new session', async () => {
    const { draw, decode, screen, wrapper } = surface()
    const first = { width: 640, height: 480, close: vi.fn() }
    const next = { ...first, width: 320, close: vi.fn() }
    const pending = Promise.withResolvers<typeof first>()
    decode.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(next)
    screen.render(frame)
    screen.clear()
    screen.render({ ...frame, width: 320 })
    await flushPromises()
    expect(draw).toHaveBeenCalledWith(next, 0, 0)
    pending.resolve(first)
    await flushPromises()
    expect(screen.view.frame.value?.width).toBe(320)
    expect(draw).toHaveBeenCalledOnce()
    expect(first.close).toHaveBeenCalledOnce()
    expect(next.close).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('addresses inspector input without switching the inspected page', async () => {
    const { connection, decode, screen, wrapper } = surface(undefined, true)
    const mouse = vi.spyOn(connection, 'mouse')
    const key = vi.spyOn(connection, 'key')
    const paste = vi.spyOn(connection, 'paste')
    decode.mockResolvedValue({ width: 640, height: 480, close: vi.fn() })
    screen.render({ ...frame, tabId: 'tools' })
    await flushPromises()
    screen.view.mouse('down', new MouseEvent('mousedown', { clientX: 310, clientY: 140 }))
    screen.view.onKey('down', new KeyboardEvent('keydown', { key: 'a' }))
    const clipboardData = new DataTransfer()
    clipboardData.setData('text', 'test')
    screen.view.onPaste(new ClipboardEvent('paste', { clipboardData }))
    expect(mouse).toHaveBeenCalledWith(expect.objectContaining({ tab: 'tools', x: 600, y: 240 }))
    expect(key).toHaveBeenCalledWith(expect.objectContaining({ tab: 'tools', key: 'a' }))
    expect(paste).toHaveBeenCalledWith('test', 'tools')
    wrapper.unmount()
  })

  it('translates coordinates and drops scheduled pointer movement on disconnect', async () => {
    const { connection, decode, screen, wrapper } = surface()
    const mouse = vi.spyOn(connection, 'mouse')
    const cancel = vi.fn()
    vi.stubGlobal('requestAnimationFrame', () => 17)
    vi.stubGlobal('cancelAnimationFrame', cancel)
    decode.mockResolvedValue({ width: 640, height: 480, close: vi.fn() })
    screen.render(frame)
    await flushPromises()
    const event = new MouseEvent('mousedown', { clientX: 170, clientY: 140 })
    screen.view.mouse('down', event)
    expect(mouse).toHaveBeenCalledWith(expect.objectContaining({ x: 320, y: 240 }))
    screen.view.onMove(event)
    screen.clear()
    expect(cancel).toHaveBeenCalledWith(17)
    wrapper.unmount()
  })

  it('draws new pixels without invalidating the viewport on every scroll frame', async () => {
    const { draw, decode, screen, wrapper } = surface()
    decode.mockResolvedValue({ width: 640, height: 480, close: vi.fn() })
    screen.render(frame)
    await flushPromises()
    const initial = screen.view.frame.value
    screen.render({ ...frame, seq: 2, scrollY: 80 })
    await flushPromises()
    expect(draw).toHaveBeenCalledTimes(2)
    expect(screen.view.frame.value).toBe(initial)
    wrapper.unmount()
  })

  it('preserves trackpad precision and converts line and page scrolling to browser pixels', async () => {
    const { connection, decode, screen, wrapper } = surface()
    const mouse = vi.spyOn(connection, 'mouse')
    decode.mockResolvedValue({ width: 640, height: 480, close: vi.fn() })
    screen.render(frame)
    await flushPromises()
    for (const [deltaMode, x, y] of [[0, 0.25, -2], [1, 4, -32], [2, 160, -960]] as const) {
      screen.view.onWheel(new WheelEvent('wheel', { clientX: 170, clientY: 140, deltaMode, deltaX: 0.25, deltaY: -2 }))
      expect(mouse).toHaveBeenLastCalledWith(expect.objectContaining({ event: 'wheel', deltaX: x, deltaY: y }))
    }
    wrapper.unmount()
  })

  it('follows rapid splitter movement and only sends the final viewport to Chrome', async () => {
    vi.useFakeTimers()
    const { connection, decode, resize, screen, wrapper } = surface()
    const viewport = vi.spyOn(connection, 'setViewport')
    decode.mockResolvedValue({ width: 640, height: 480, close: vi.fn() })
    screen.render(frame)
    await Promise.resolve()
    for (const width of [420, 900, 560, 810]) {
      resize(width)
      expect(screen.view.drawn.value).toEqual({ width, height: 300 })
      vi.advanceTimersByTime(40)
      expect(viewport).not.toHaveBeenCalled()
    }
    vi.advanceTimersByTime(100)
    expect(viewport).toHaveBeenCalledExactlyOnceWith('custom', 810, 300, window.devicePixelRatio || 1)
    screen.view.pickViewport('mobile')
    expect(screen.view.drawn.value).toEqual({ width: 400, height: 300 })
    wrapper.unmount()
  })

  it('does not overwrite a newly selected viewport with a delayed resize', () => {
    vi.useFakeTimers()
    const { connection, resize, screen, wrapper } = surface()
    const viewport = vi.spyOn(connection, 'setViewport')
    resize()
    screen.view.pickViewport('mobile')
    vi.advanceTimersByTime(200)
    expect(viewport).toHaveBeenCalledExactlyOnceWith('mobile')
    wrapper.unmount()
  })

  it('publishes a pending fit once when the display changes during a resize', () => {
    vi.useFakeTimers()
    const { connection, resize, ratio, screen, wrapper } = surface()
    const viewport = vi.spyOn(connection, 'setViewport')
    resize()
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(2)
    ratio.dispatchEvent(new Event('change'))
    expect(screen.viewportOption()).toEqual({ viewport: { preset: 'custom', width: 400, height: 300, deviceScaleFactor: 2 } })
    vi.advanceTimersByTime(200)
    expect(viewport).toHaveBeenCalledExactlyOnceWith('custom', 400, 300, 2)
    wrapper.unmount()
    ratio.dispatchEvent(new Event('change'))
    expect(viewport).toHaveBeenCalledOnce()
  })

  it('refits a tab stuck at its launch size only once and respects a device preset', () => {
    vi.useFakeTimers()
    const { connection, decode, screen, resize, wrapper } = surface()
    decode.mockResolvedValue({ width: 800, height: 600, close: vi.fn() })
    const viewport = vi.spyOn(connection, 'setViewport')
    resize()
    vi.advanceTimersByTime(200)
    viewport.mockClear()
    const stale = { ...frame, width: 1280, height: 714 }
    screen.render(stale)
    screen.render(stale)
    expect(viewport).toHaveBeenCalledExactlyOnceWith('custom', 400, 300, window.devicePixelRatio || 1)
    screen.render({ ...frame, width: 400, height: 300, scale: 2 })
    expect(viewport).toHaveBeenCalledOnce()
    screen.view.pickViewport('mobile')
    viewport.mockClear()
    screen.render(stale)
    expect(viewport).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('aligns the agent overlay with the painted page and clears it on disconnect', async () => {
    const { screen, decode, resize, wrapper } = surface()
    const rect = { x: 320, y: 240, width: 160, height: 48 }
    expect(screen.view.resolveTarget(rect)).toBeNull()
    resize()
    decode.mockResolvedValue({ width: 1280, height: 960, close: vi.fn() })
    screen.render(frame)
    await flushPromises()
    expect(screen.view.drawn.value).toEqual({ width: 400, height: 300 })
    expect(screen.view.resolveTarget(rect)).toEqual({ left: '50%', top: '50%', width: '25%', height: '10%' })
    screen.clear()
    expect(screen.view.resolveTarget(rect)).toBeNull()
    wrapper.unmount()
  })

  it('leaves mobile emulation unchanged on display changes and drops pending fits on disconnect', () => {
    vi.useFakeTimers()
    const { connection, resize, ratio, screen, wrapper } = surface()
    const viewport = vi.spyOn(connection, 'setViewport')
    screen.view.pickViewport('mobile')
    ratio.dispatchEvent(new Event('change'))
    expect(screen.viewportOption()).toEqual({ viewport: { preset: 'mobile' } })
    expect(viewport).toHaveBeenCalledExactlyOnceWith('mobile')
    screen.view.pickViewport('custom')
    viewport.mockClear()
    resize()
    screen.clear()
    vi.advanceTimersByTime(200)
    expect(viewport).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})

// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useBrowserSurface } from '~/composables/browser/useBrowserSurface'
import type { BrowserFrame } from '~/lib/browser/types'
import { MockBrowserApi } from '~/lib/browser/mock'

const frame: BrowserFrame = {
  width: 640, height: 480, scrollX: 0, scrollY: 0, scale: 1, tabId: 'one',
  seq: 1, timestamp: 0, mime: 'image/jpeg', data: new Uint8Array()
}

function surface() {
  const connection = new MockBrowserApi().open('one')
  const draw = vi.fn()
  const decode = vi.fn()
  let resize!: () => void
  vi.stubGlobal('createImageBitmap', decode)
  vi.stubGlobal('matchMedia', () => new EventTarget())
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: (entries: { contentRect: { width: number, height: number } }[]) => void) {
      resize = () => callback([{ contentRect: { width: 400, height: 300 } }])
    }

    observe() {}
    disconnect() {}
  })
  let screen!: ReturnType<typeof useBrowserSurface>
  const wrapper = mount(defineComponent({
    setup() {
      screen = useBrowserSurface(() => connection)
      return () => h('div', { ref: screen.view.stage }, h('canvas', { ref: screen.view.canvas }))
    }
  }))
  const canvas = screen.view.canvas.value!
  Object.defineProperty(canvas, 'getContext', { value: () => ({ drawImage: draw }) })
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 320, 240))
  return { connection, draw, decode, resize, screen, wrapper }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('browser surface', () => {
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
})

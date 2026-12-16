// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { usePaneViewport } from '~/composables/panes/usePaneViewport'

const desktop = vi.hoisted(() => vi.fn(() => false))
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: desktop }))

function page() {
  const media = Object.assign(new EventTarget(), { matches: false })
  const matchMedia = vi.fn(() => media)
  const disconnect = vi.fn()
  vi.stubGlobal('matchMedia', matchMedia)
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect = disconnect
  })
  let viewport!: ReturnType<typeof usePaneViewport>
  const wrapper = mount(defineComponent({
    setup() {
      viewport = usePaneViewport(ref(0))
      return () => viewport.wide.value ? h('div', { ref: viewport.paneArea }) : null
    }
  }))
  const resize = (matches: boolean) => media.dispatchEvent(Object.assign(new Event('change'), { matches }))
  return { viewport, wrapper, resize, disconnect, matchMedia }
}

afterEach(() => {
  desktop.mockReset()
  vi.unstubAllGlobals()
})

describe('pane viewport', () => {
  it('disconnects replaced pane areas and releases the media listener when leaving the page', async () => {
    const { viewport, wrapper, resize, disconnect } = page()
    await nextTick()
    expect(viewport.wide.value).toBe(false)
    resize(true)
    await nextTick()
    expect(viewport.paneArea.value).toBeInstanceOf(HTMLElement)
    resize(false)
    await nextTick()
    expect(disconnect).toHaveBeenCalled()
    wrapper.unmount()
    resize(true)
    expect(viewport.wide.value).toBe(false)
  })

  it('does not subscribe to the browser breakpoint in the desktop app', async () => {
    desktop.mockReturnValue(true)
    const { viewport, wrapper, matchMedia, disconnect } = page()
    await nextTick()
    expect(viewport.wide.value).toBe(true)
    expect(matchMedia).not.toHaveBeenCalled()
    wrapper.unmount()
    expect(disconnect).toHaveBeenCalledOnce()
  })
})

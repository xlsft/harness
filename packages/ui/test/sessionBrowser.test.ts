// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, reactive, shallowRef } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionBrowser } from '~/composables/useSessionBrowser'
import { createSessionState } from '~/lib/session/reducer'
import { MockBrowserApi } from '~/lib/browser/mock'
import type { BrowserApi } from '~/lib/browser/types'

let browser: BrowserApi
const connection = reactive({ version: 1 })
const resume = vi.fn()
vi.mock('~/stores/browser.store', () => ({ useBrowserStore: () => browser }))
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
vi.mock('~/stores/session.store', () => ({ useSessionStore: () => ({ resume }) }))

function openPane() {
  const session = shallowRef(createSessionState('first'))
  let pane!: ReturnType<typeof useSessionBrowser>
  const wrapper = mount(defineComponent({
    setup() {
      pane = useSessionBrowser(() => session.value)
      return () => null
    }
  }))
  return { session, wrapper, pane }
}

beforeEach(() => {
  browser = new MockBrowserApi({ latencyMs: 1 })
  connection.version = 1
  vi.stubGlobal('matchMedia', () => new EventTarget())
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('session browser', () => {
  it('opens a browser, forwards navigation and releases the connection when unmounted', async () => {
    const open = vi.spyOn(browser, 'open')
    const { wrapper, pane } = openPane()
    await flushPromises()
    const conn = open.mock.results[0]!.value
    await conn.connect()
    expect(pane.state.value?.sessionId).toBe('first')
    const navigate = vi.spyOn(conn, 'navigate')
    pane.address.value = 'example.org'
    pane.go()
    expect(navigate).toHaveBeenCalledWith('https://example.org')
    const viewport = vi.spyOn(conn, 'setViewport')
    pane.view.pickViewport('mobile')
    expect(viewport).toHaveBeenCalledWith('mobile')
    wrapper.unmount()
    expect(conn.state).toBe('closed')
  })

  it('keeps browser controls offline until the client connects', async () => {
    connection.version = 0
    const open = vi.spyOn(browser, 'open')
    const { wrapper } = openPane()
    expect(open).not.toHaveBeenCalled()
    connection.version = 1
    await flushPromises()
    expect(open).toHaveBeenCalledOnce()
    wrapper.unmount()
  })
})

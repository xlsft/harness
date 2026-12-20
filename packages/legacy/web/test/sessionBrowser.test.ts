// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, reactive, shallowRef } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionBrowser } from '~/composables/browser/useSessionBrowser'
import { createSessionState } from '~/lib/session/reducer'
import { BrowserConnection } from '~/lib/browser/connection'
import { MockBrowserApi } from '~~/test/fixtures/workspace/browser'

let browser: MockBrowserApi
const connection = reactive({ version: 1 })
const resume = vi.fn()
const openArtifact = vi.fn()
vi.mock('~/stores/library.store', () => ({ useLibraryStore: () => ({ openArtifact }) }))
const sessions = {
  resume, account: { server: 'https://server.test' }, currentId: 'first',
  sessions: { editor: {} }, drafts: { editor: '' }
}
vi.mock('~/stores/browser.store', () => ({ useBrowserStore: () => browser }))
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
vi.mock('~/stores/session.store', () => ({ useSessionStore: () => sessions }))

function closedSession(id: string) {
  return new BrowserConnection({
    open: async () => { throw new Error('Session not open') },
    socket: vi.fn()
  }, id, { reconnect: false })
}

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
  openArtifact.mockReset()
  resume.mockReset()
  connection.version = 1
  vi.stubGlobal('useSessionStore', () => sessions)
  vi.stubGlobal('useState', () => shallowRef(''))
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
  it.each([true, false])('requests a single grant for a restored access page, allowed=%s', async (allowed) => {
    const href = 'https://server.test/artifact/art_demo'
    if (allowed) openArtifact.mockResolvedValue({ url: href + '?launch=fresh' })
    else openArtifact.mockRejectedValue(new Error('Denied'))
    await browser.openUrl('first', href)
    const { pane, wrapper } = openPane()
    try {
      await vi.waitFor(() => expect(pane.tab.value?.url).toContain('#harness-theme='))
      const state = pane.state.value!
      pane.state.value = { ...state, tabs: state.tabs.map(tab => ({ ...tab, loading: false, title: '403 · Access required · Harness' })) }
      await vi.waitFor(() => expect(openArtifact).toHaveBeenCalledExactlyOnceWith({ id: 'art_demo' }))
      await vi.waitFor(() => expect(pane.tab.value?.url).toContain(allowed ? '?launch=fresh#harness-theme=' : '/art_demo#harness-theme='))
    } finally {
      wrapper.unmount()
    }
  })

  it('connects a direct artifact link and opens the editor from the embedded viewer', async () => {
    const navigate = vi.fn()
    vi.stubGlobal('navigateTo', navigate)
    const fullscreen = shallowRef({ first: 'browser' })
    vi.stubGlobal('useState', (name: string) => name === 'pane-fullscreen' ? fullscreen : shallowRef(null))
    const viewer = new URL('/artifact/art_demo', sessions.account.server)
    await browser.openUrl('first', viewer.href)
    const { pane, wrapper } = openPane()
    try {
      await vi.waitFor(() => expect(pane.tab.value?.url).toContain('#harness-theme='))
      const hash = new URL(pane.tab.value!.url).hash
      const channel = new URLSearchParams(hash.slice('#harness-theme='.length)).get('ask')
      expect(channel).toBeTruthy()
      const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(channel!), c => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt'])
      const encoder = new TextEncoder()
      const text = '> Artifact art_demo · v2 · Sales\n> Total\n\n'
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const payload = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(viewer.pathname) }, key,
        encoder.encode(JSON.stringify({ text, sessionId: 'editor', at: Date.now() })))
      viewer.hash = 'harness-ask=' + btoa(String.fromCharCode(...iv, ...new Uint8Array(payload)))
      pane.address.value = viewer.href
      pane.go()
      await vi.waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith({ path: '/', query: { session: 'editor' } }))
      expect(sessions.drafts.editor).toBe(text)
      expect(fullscreen.value.first).toBeUndefined()
      await vi.waitFor(() => expect(pane.tab.value?.url).toContain('#harness-theme='))
    } finally {
      sessions.drafts.editor = ''
      wrapper.unmount()
    }
  })

  it('keeps a failed stop visible and allows one retry without reopening', async () => {
    const open = vi.spyOn(browser, 'open')
    const close = vi.spyOn(browser, 'closeBrowser').mockRejectedValueOnce(new Error('Busy'))
    const { wrapper, pane } = openPane()
    await flushPromises()
    const stopped = pane.stopBrowser()
    expect(await pane.stopBrowser()).toBe(false)
    expect(await stopped).toBe(false)
    expect(pane.stopPhase.value).toBe('failed')
    expect(pane.error.value).toBe('Busy')
    expect(await pane.stopBrowser()).toBe(true)
    expect(close).toHaveBeenCalledTimes(2)
    expect(open).toHaveBeenCalledOnce()
    expect(pane.error.value).toBe('')
    wrapper.unmount()
  })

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

  it('keeps an active edit through page updates but never submits it into another tab', async () => {
    const open = vi.spyOn(browser, 'open')
    const { wrapper, pane } = openPane()
    await flushPromises()
    const conn = open.mock.results[0]!.value
    await conn.connect()
    pane.editing.value = true
    pane.address.value = 'unfinished query'
    pane.navigation.takeover()
    await vi.waitFor(() => expect(pane.takenOver.value).toBe(true))
    expect(pane.address.value).toBe('unfinished query')
    conn.newTab('https://next.example')
    await vi.waitFor(() => expect(pane.tab.value?.url).toBe('https://next.example'))
    expect(pane.address.value).toBe('https://next.example')
    const navigate = vi.spyOn(conn, 'navigate')
    pane.go()
    expect(navigate).toHaveBeenCalledWith('https://next.example')
    wrapper.unmount()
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

  it('ignores late availability errors and the previous Chrome status', async () => {
    const stale = Promise.withResolvers<never>()
    vi.spyOn(browser, 'getBrowserAvailability').mockReturnValueOnce(stale.promise)
    const chrome = Promise.withResolvers<Awaited<ReturnType<typeof browser.getRealChrome>>>()
    vi.spyOn(browser, 'getRealChrome').mockReturnValueOnce(chrome.promise)
    const { pane, session, wrapper } = openPane()
    session.value = createSessionState('second')
    await flushPromises()
    session.value = createSessionState('third')
    await flushPromises()
    stale.reject(new Error('[unavailable] old session'))
    chrome.resolve({ available: true, inUse: false, allowedSites: [] })
    await flushPromises()
    expect(pane.error.value).toBe('')
    expect(pane.chromeAvailable.value).toBe(false)
    wrapper.unmount()
  })

  it('drops address edits and keeps late commands from closing or reconnecting a different session', async () => {
    const close = Promise.withResolvers<undefined>()
    const change = Promise.withResolvers<undefined>()
    vi.spyOn(browser, 'closeBrowser').mockReturnValueOnce(close.promise)
    vi.spyOn(browser, 'useRealChrome').mockReturnValueOnce(change.promise)
    const open = vi.spyOn(browser, 'open')
    const { pane, session, wrapper } = openPane()
    await flushPromises()
    pane.address.value = 'first.session'
    pane.editing.value = true
    const switched = pane.switchChrome(true)
    const stopped = pane.stopBrowser()
    session.value = createSessionState('second')
    await flushPromises()
    close.resolve(undefined)
    change.resolve(undefined)
    expect(await stopped).toBe(false)
    await switched
    expect(pane.address.value).not.toBe('first.session')
    expect(pane.editing.value).toBe(false)
    expect(open).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('cancels the install progress subscription and ignores late updates on disconnect', async () => {
    browser = new MockBrowserApi({ available: false })
    const cancel = vi.fn()
    const pending = Promise.withResolvers<undefined>()
    const install = vi.spyOn(browser, 'install').mockReturnValue({ cancel, done: pending.promise })
    const { pane, wrapper } = openPane()
    await flushPromises()
    const attempt = pane.install()
    await pane.install()
    expect(install).toHaveBeenCalledOnce()
    connection.version = 0
    await flushPromises()
    expect(cancel).toHaveBeenCalledOnce()
    install.mock.calls[0]![0]?.(25, 100)
    expect(pane.installing.value).toBeNull()
    expect(pane.availability.value).toBeNull()
    pending.resolve(undefined)
    await attempt
    wrapper.unmount()
  })

  it('resumes a closed session only once before surfacing a second opening failure', async () => {
    const open = vi.spyOn(browser, 'open').mockImplementation(closedSession)
    const { pane, wrapper } = openPane()
    await flushPromises()
    expect(resume).toHaveBeenCalledExactlyOnceWith('first')
    expect(open).toHaveBeenCalledTimes(2)
    expect(pane.error.value).toBe('Session not open')
    wrapper.unmount()
  })

  it('keeps the replacement stream when an earlier session finishes resuming', async () => {
    const pending = Promise.withResolvers<undefined>()
    resume.mockReturnValueOnce(pending.promise)
    const open = vi.spyOn(browser, 'open').mockImplementationOnce(closedSession)
    const { pane, session, wrapper } = openPane()
    await flushPromises()
    expect(resume).toHaveBeenCalledExactlyOnceWith('first')
    session.value = createSessionState('second')
    await flushPromises()
    pending.resolve(undefined)
    await flushPromises()
    expect(open.mock.calls.map(([id]) => id)).toEqual(['first', 'second'])
    expect(pane.state.value?.sessionId).toBe('second')
    expect(pane.link.value).toBe('open')
    expect(pane.error.value).toBe('')
    wrapper.unmount()
  })

  it('reports synchronous connection errors and lets the user retry', async () => {
    const open = vi.spyOn(browser, 'open').mockImplementationOnce(() => {
      throw new Error('[unavailable] connection lost')
    })
    const { pane, wrapper } = openPane()
    await flushPromises()
    expect(pane.error.value).toBe('connection lost')
    await pane.start()
    expect(open).toHaveBeenCalledTimes(2)
    expect(pane.error.value).toBe('')
    wrapper.unmount()
  })
})

// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { usePluginFrame } from '~/composables/extensions/usePluginFrame'
import { MockPluginsApi } from '~~/test/fixtures/extensions/plugins'
import { PLUGIN_UI_VERSION } from '~/lib/plugins/ui'
import { createSessionState } from '~/lib/session/reducer'

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function setup() {
  const api = Object.assign(new MockPluginsApi(), { connected: true })
  const pane = (await api.listUi()).panes[0]!
  const session = reactive(createSessionState('s1'))
  const open = ref({ s1: { pluginId: pane.pluginId, paneId: pane.id, title: pane.title } })
  const refresh = vi.fn()
  const openPane = vi.fn()
  const path = ref('')
  vi.stubGlobal('useExtensionsStore', () => api)
  vi.stubGlobal('usePluginPane', () => ({ open, refresh }))
  vi.stubGlobal('useAppearance', () => ({ theme: ref('dark') }))
  vi.stubGlobal('usePanes', () => ({ openPane }))
  vi.stubGlobal('useState', () => path)
  let bridge!: ReturnType<typeof usePluginFrame>
  mount({
    setup() {
      bridge = usePluginFrame(() => session)
      return () => null
    }
  })
  await flushPromises()
  const frame = document.createElement('iframe')
  const post = vi.fn()
  Object.defineProperty(frame, 'contentWindow', { value: { postMessage: post } })
  bridge.frame.value = frame
  function send(id: number, method: string, fields: object = {}, source = frame.contentWindow) {
    const data = { id, method, v: PLUGIN_UI_VERSION, harnessPlugin: bridge.page.value!.nonce, ...fields }
    window.dispatchEvent(new MessageEvent('message', { data, source }))
  }
  return { api, bridge, send, post, refresh, openPane, path, session }
}

it('checks the frame and nonce, then answers concurrent calls through one host decision', async () => {
  const { api, bridge, send, post, refresh } = await setup()
  const calls = vi.spyOn(api, 'callUi')
  const grant = vi.spyOn(api, 'setPluginUiGrant')
  send(1, 'session.read', { harnessPlugin: 'old' })
  send(2, 'session.read', {}, window)
  expect(calls).not.toHaveBeenCalled()
  send(3, 'session.read')
  send(4, 'session.read')
  await flushPromises()
  expect(bridge.capability.value).toBe('session.read')
  await bridge.decide(true)
  await flushPromises()
  const { pane, contentHash } = bridge.page.value!.doc
  expect(grant).toHaveBeenCalledExactlyOnceWith({ pluginId: pane.pluginId, capability: 'session.read', granted: true, contentHash })
  expect(refresh).toHaveBeenCalledOnce()
  expect(bridge.capability.value).toBeUndefined()
  expect(post.mock.calls.map(([message]) => message.id)).toEqual([3, 4])
})

it('keeps refusal local to this load and stops a second document navigation', async () => {
  const { bridge, send, post } = await setup()
  send(1, 'session.read')
  await flushPromises()
  await bridge.decide(false)
  send(2, 'session.read')
  await flushPromises()
  expect(post.mock.calls.map(([message]) => message.error.code)).toEqual(['denied', 'denied'])
  expect(bridge.capability.value).toBeUndefined()
  bridge.onLoad()
  expect(bridge.stopped.value).toBe(false)
  bridge.onLoad()
  expect(bridge.stopped.value).toBe(true)
})

it('retains only the latest document when two reloads finish in reverse order', async () => {
  const { api, bridge } = await setup()
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof api.getPane>>>()
  vi.spyOn(api, 'getPane').mockReturnValueOnce(delayed.promise)
  const stale = bridge.load()
  await bridge.load()
  const active = bridge.page.value!
  delayed.resolve({ ...active.doc, pluginName: 'Retired document' })
  await stale
  expect(bridge.page.value?.nonce).toBe(active.nonce)
})

it('retires in-flight method results and pending prompts when the frame reloads', async () => {
  const { api, bridge, send, post } = await setup()
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof api.callUi>>>()
  vi.spyOn(api, 'callUi').mockReturnValueOnce(delayed.promise)
  send(1, 'session.read')
  send(2, 'theme.read')
  await flushPromises()
  expect(bridge.capability.value).toBe('theme.read')
  await bridge.load()
  delayed.resolve({ resultJson: '{"id":"earlier"}', needsApproval: '', openFile: '', theme: false })
  await flushPromises()
  expect(post).not.toHaveBeenCalled()
  send(1, 'theme.read')
  await flushPromises()
  expect(bridge.capability.value).toBe('theme.read')
})

it('keeps the new prompt independent of a decision made before reload', async () => {
  const { api, bridge, send, post } = await setup()
  const delayed = Promise.withResolvers<undefined>()
  vi.spyOn(api, 'setPluginUiGrant').mockReturnValueOnce(delayed.promise)
  send(1, 'session.read')
  await flushPromises()
  const previous = bridge.decide(true)
  await bridge.load()
  send(1, 'session.read')
  await flushPromises()
  delayed.resolve(undefined)
  await previous
  expect(bridge.capability.value).toBe('session.read')
  expect(post).not.toHaveBeenCalled()
})

it('drops a late subscription event from the previous document', async () => {
  const { api, bridge, session, send, post } = await setup()
  send(1, 'session.read')
  await flushPromises()
  await bridge.decide(true)
  await flushPromises()
  post.mockClear()
  send(2, 'session.read', { subscribe: 'session' })
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof api.callUi>>>()
  const read = vi.spyOn(api, 'callUi').mockReturnValueOnce(delayed.promise)
  session.meta.title = 'Renamed'
  await flushPromises()
  expect(read).toHaveBeenCalledOnce()
  await bridge.load()
  delayed.resolve({ resultJson: '{"id":"earlier"}', needsApproval: '', openFile: '', theme: false })
  await flushPromises()
  expect(post).not.toHaveBeenCalled()
})

it('answers interleaved calls in prompt order and forgets refusals on reload', async () => {
  const { bridge, send, post } = await setup()
  send(1, 'session.read')
  send(2, 'theme.read')
  send(3, 'session.read')
  await flushPromises()
  expect(bridge.capability.value).toBe('session.read')
  await bridge.decide(false)
  await flushPromises()
  expect(post.mock.calls.map(([message]) => message.id)).toEqual([1, 3])
  expect(bridge.capability.value).toBe('theme.read')
  await bridge.decide(false)
  await flushPromises()
  expect(post.mock.calls.map(([message]) => message.id)).toEqual([1, 3, 2])
  await bridge.load()
  send(1, 'session.read')
  await flushPromises()
  expect(bridge.capability.value).toBe('session.read')
})

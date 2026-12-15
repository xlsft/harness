// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { usePluginFrame } from '~/composables/extensions/usePluginFrame'
import { MockPluginsApi } from '~/lib/plugins/mock'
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
  const session = createSessionState('s1')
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
  return { api, bridge, send, post, refresh, openPane, path }
}

it('checks the frame and nonce, then answers concurrent calls through one host decision', async () => {
  const { api, bridge, send, post, refresh } = await setup()
  const calls = vi.spyOn(api, 'callUi')
  const grant = vi.spyOn(api, 'setUiGrant')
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
  expect(grant).toHaveBeenCalledExactlyOnceWith(pane.pluginId, 'session.read', true, contentHash)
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

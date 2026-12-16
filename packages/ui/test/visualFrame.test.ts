// @vitest-environment happy-dom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useVisualFrame } from '~/composables/panes/useVisualFrame'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

function setup() {
  const theme = ref('dark')
  const visual = ref({ id: 'graph', html: '<p>graph</p>' })
  const session = ref('one')
  const send = vi.fn()
  const resize = vi.fn()
  vi.stubGlobal('useAppearance', () => ({ theme }))
  vi.stubGlobal('useSessionStore', () => ({ send }))
  let bridge!: ReturnType<typeof useVisualFrame>
  const wrapper = mount({
    setup() {
      bridge = useVisualFrame(() => session.value, () => visual.value, resize)
      return () => null
    }
  })
  const frame = document.createElement('iframe')
  Object.defineProperty(frame, 'contentWindow', { value: {} })
  bridge.frame.value = frame
  function post(fields: object, source = frame.contentWindow) {
    const data = { harnessVisual: bridge.nonce.value, ...fields }
    window.dispatchEvent(new MessageEvent('message', { data, source }))
  }
  return { wrapper, bridge, session, visual, theme, send, resize, post }
}

it('requires both the current frame and nonce for messages and removes the listener on disposal', () => {
  const { wrapper, send, resize, post } = setup()
  const message = { send: '  use 80% ', height: 240 }
  post(message, window)
  post(message, null)
  post({ ...message, harnessVisual: 'other' })
  expect(send).not.toHaveBeenCalled()
  expect(resize).not.toHaveBeenCalled()
  post({ send: '   ', height: '123' })
  post(message)
  expect(send).toHaveBeenCalledExactlyOnceWith('one', '[from visual graph] use 80%')
  expect(resize).toHaveBeenCalledExactlyOnceWith(240)
  wrapper.unmount()
  post(message)
  expect(send).toHaveBeenCalledOnce()
  expect(resize).toHaveBeenCalledOnce()
})

it('rebuilds the document on replay and routes subsequent messages to the current visual', async () => {
  const { bridge, session, visual, theme, send, post } = setup()
  const previous = bridge.nonce.value
  expect(bridge.srcdoc.value).toContain(previous)
  expect(bridge.srcdoc.value).toContain('Content-Security-Policy')
  bridge.replay()
  expect(bridge.nonce.value).not.toBe(previous)
  expect(bridge.srcdoc.value).toContain(bridge.nonce.value)
  post({ send: 'retired', harnessVisual: previous })
  theme.value = ''
  expect(bridge.srcdoc.value).toBe('')
  theme.value = 'light'
  session.value = 'two'
  visual.value = { id: 'map', html: '<p>map</p>' }
  await nextTick()
  expect(bridge.srcdoc.value).toContain('<p>map</p>')
  post({ send: 'next' })
  expect(send).toHaveBeenCalledExactlyOnceWith('two', '[from visual map] next')
})

it.each(['session', 'visual', 'html', 'theme'])('rejects queued messages immediately after a %s change', (change) => {
  const { bridge, session, visual, theme, send, resize, post } = setup()
  const retired = bridge.nonce.value
  if (change === 'session') session.value = 'two'
  if (change === 'visual') visual.value.id = 'map'
  if (change === 'html') visual.value.html = '<p>next version</p>'
  if (change === 'theme') theme.value = 'light'
  post({ harnessVisual: retired, send: 'retired', height: 777 })
  expect(send).not.toHaveBeenCalled()
  expect(resize).not.toHaveBeenCalled()
  expect(bridge.srcdoc.value).toContain(bridge.nonce.value)
  post({ send: 'current', height: 160 })
  expect(send).toHaveBeenCalledExactlyOnceWith(session.value, `[from visual ${visual.value.id}] current`)
  expect(resize).toHaveBeenCalledExactlyOnceWith(160)
})

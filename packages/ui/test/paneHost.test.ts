// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Host from '~/components/pane/Host.vue'
import { createSessionState } from '~/lib/session/reducer'

vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => false }))
vi.mock('~/lib/panes/registry', () => ({
  PANE_REGISTRY: {
    files: {
      title: () => 'Files',
      component: { template: '<section><header data-panel-header><button>Tab</button><input></header><main /></section>' }
    }
  }
}))

function mountHost(full = false) {
  const startDrag = vi.fn()
  const leave = vi.fn()
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('usePanes', () => ({}))
  vi.stubGlobal('usePluginPane', () => ({ open: ref({}) }))
  vi.stubGlobal('usePaneLayout', () => ({ drag: ref(), startDrag }))
  vi.stubGlobal('usePaneFullscreen', () => ({ isFull: () => full, leave }))
  const wrapper = mount(Host, {
    props: { pane: 'files', session: createSessionState('one') },
    global: { stubs: { UiIconButton: true }, mocks: { tt: String } }
  })
  return { wrapper, startDrag, leave }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it('uses the header hit area even when it wraps and leaves fields and content alone', async () => {
  const { wrapper, startDrag } = mountHost()
  await wrapper.get('main').trigger('pointerdown', { button: 0, clientY: 20 })
  await wrapper.get('input').trigger('pointerdown', { button: 0 })
  await wrapper.get('button').trigger('pointerdown', { button: 2 })
  expect(startDrag).not.toHaveBeenCalled()
  await wrapper.get('button').trigger('pointerdown', { button: 0, clientY: 80 })
  expect(startDrag).toHaveBeenCalledWith('files', expect.anything())
  wrapper.unmount()
})

it('lets an overlay consume Escape and releases the shortcut on unmount', () => {
  const { wrapper, leave } = mountHost(true)
  const escape = () => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  const consumed = escape()
  consumed.preventDefault()
  document.dispatchEvent(consumed)
  const overlay = document.createElement('div')
  overlay.setAttribute('role', 'dialog')
  overlay.dataset.state = 'open'
  document.body.append(overlay)
  overlay.dispatchEvent(escape())
  overlay.remove()
  expect(leave).not.toHaveBeenCalled()
  document.dispatchEvent(escape())
  expect(leave).toHaveBeenCalledWith('one')
  wrapper.unmount()
  document.dispatchEvent(escape())
  expect(leave).toHaveBeenCalledOnce()
})

// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useShortcuts } from '~/composables/accessibility/useShortcuts'
import PageHeader from '~/components/page/Header.vue'
import Host from '~/components/pane/Host.vue'
import { createSessionState } from '~/lib/session/reducer'

vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => false }))
vi.mock('~/lib/panes/views', () => ({
  PANE_VIEWS: {
    files: { template: '<section><header data-panel-header><button>Tab</button><input></header><main /></section>' }
  }
}))

function mountHost(full = false) {
  const startDrag = vi.fn()
  const leave = vi.fn()
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('useState', () => ref(false))
  vi.stubGlobal('tt', String)
  vi.stubGlobal('usePanes', () => ({}))
  vi.stubGlobal('usePluginPane', () => ({ open: ref({}) }))
  vi.stubGlobal('usePaneLayout', () => ({ drag: ref(), startDrag }))
  vi.stubGlobal('usePaneFullscreen', () => ({ isFull: () => full, leave }))
  const wrapper = mount(Host, {
    props: { pane: 'files', session: createSessionState('one') },
    global: {
      components: { PageHeader },
      stubs: { UiIconButton: { props: ['label'], template: '<button :aria-label="label" />' } },
      mocks: { tt: String }
    }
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

it('leaves full screen before Escape can interrupt the running turn', () => {
  const interrupt = vi.fn()
  for (const [name, value] of Object.entries({
    useSessionStore: () => ({ current: { meta: { id: 'one', status: 'working' } }, interrupt }),
    useRoute: () => ({}),
    usePanes: () => ({}),
    useState: vi.fn(),
    useSettingsModal: () => ({ isOpen: { value: false } }),
    defineShortcuts: vi.fn()
  })) vi.stubGlobal(name, value)
  const page = mount({ setup: useShortcuts, template: '<div />' })
  const { wrapper, leave } = mountHost(true)
  const press = (repeat = false) => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', repeat, bubbles: true, cancelable: true }))
  const popover = document.createElement('div')
  popover.setAttribute('data-reka-popper-content-wrapper', '')
  document.body.append(popover)
  try {
    expect(press()).toBe(true)
    expect(leave).not.toHaveBeenCalled()
    popover.remove()
    expect(press(true)).toBe(true)
    expect(leave).not.toHaveBeenCalled()
    expect(press()).toBe(false)
    expect(leave).toHaveBeenCalledExactlyOnceWith('one')
    expect(interrupt).not.toHaveBeenCalled()
    wrapper.unmount()
    expect(press(true)).toBe(true)
    expect(interrupt).not.toHaveBeenCalled()
    expect(press()).toBe(false)
    expect(interrupt).toHaveBeenCalledExactlyOnceWith('one')
  } finally {
    popover.remove()
    if (wrapper.exists()) wrapper.unmount()
    page.unmount()
  }
})

it('returns from full screen through the shared header without exposing the sidebar', async () => {
  const { wrapper, leave } = mountHost(true)
  const header = wrapper.get('header[data-tauri-drag-region]')
  expect(header.classes()).toContain('pl-2')
  expect(header.findAll('button')).toHaveLength(1)
  await header.get('[aria-label="Back"]').trigger('click')
  expect(leave).toHaveBeenCalledExactlyOnceWith('one')
  wrapper.unmount()
})

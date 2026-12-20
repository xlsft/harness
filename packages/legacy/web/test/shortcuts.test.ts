// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { useShortcuts } from '~/composables/accessibility/useShortcuts'

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it('leaves Escape and reverse tabbing to overlays before handling session commands', () => {
  const navigateTo = vi.fn()
  const defineShortcuts = vi.fn()
  const store = { current: { meta: { id: 's', status: 'working' } }, interrupt: vi.fn(), cycleMode: vi.fn() }
  for (const [name, value] of Object.entries({
    useSessionStore: () => store,
    navigateTo,
    useRoute: () => ({ query: { issue: 'card', fork: 'old' } }),
    usePanes: () => ({}),
    useState: vi.fn(),
    useSettingsModal: () => ({ isOpen: { value: false } }),
    defineShortcuts
  })) vi.stubGlobal(name, value)
  const wrapper = mount({ setup: useShortcuts, template: '<div />' })
  defineShortcuts.mock.calls[0]![0].meta_n()
  expect(navigateTo).toHaveBeenCalledExactlyOnceWith({ path: '/', query: { new: '1' } })
  function press(key: string) {
    return window.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey: key === 'Tab', cancelable: true }))
  }
  for (const [attribute, value] of [['aria-modal', 'true'], ['data-reka-popper-content-wrapper', '']] as const) {
    const overlay = document.createElement('div')
    overlay.setAttribute(attribute, value)
    document.body.append(overlay)
    expect(press('Escape')).toBe(true)
    expect(press('Tab')).toBe(true)
    overlay.remove()
  }
  const menu = document.createElement('div')
  menu.setAttribute('role', 'menu')
  menu.dataset.state = 'open'
  document.body.append(menu)
  expect(press('Escape')).toBe(true)
  menu.remove()
  expect(store.interrupt).not.toHaveBeenCalled()
  expect(store.cycleMode).not.toHaveBeenCalled()
  store.current.meta.status = 'needs_input'
  expect(press('Escape')).toBe(true)
  store.current.meta.status = 'working'
  expect(press('Escape')).toBe(false)
  expect(press('Tab')).toBe(false)
  wrapper.unmount()
  expect(press('Escape')).toBe(true)
  expect(store.interrupt).toHaveBeenCalledExactlyOnceWith('s')
  expect(store.cycleMode).toHaveBeenCalledExactlyOnceWith('s')
})

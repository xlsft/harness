// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import UiTabs from './Tabs.vue'

const tabs = [{ label: 'First', value: 0 }, { label: 'Last', value: 1 }]

it('wraps arrow navigation and exposes a single selected tab stop', async () => {
  const wrapper = mount(UiTabs, { props: { label: 'Filters', tabs, modelValue: 0 } })
  const buttons = wrapper.findAll('[role=tab]')
  expect(buttons.map(button => button.attributes('tabindex'))).toEqual(['0', '-1'])
  await buttons[0]!.trigger('keydown', { key: 'ArrowLeft' })
  expect(wrapper.emitted('update:modelValue')).toEqual([[1]])
  await wrapper.setProps({ modelValue: 1 })
  expect(buttons[1]!.attributes('aria-selected')).toBe('true')
  expect(wrapper.findAll('button')).toHaveLength(2)
})

it('closing an inactive tab never selects it, including with the keyboard', async () => {
  const onClose = vi.fn()
  const wrapper = mount(UiTabs, {
    props: { label: 'Documents', tabs, modelValue: 0, variant: 'workspace', onClose },
    global: { mocks: { tt: (key: string) => key }, stubs: { UiIcon: true } }
  })
  await wrapper.findAll('[aria-label="Close tab"]')[1]!.trigger('click')
  expect(onClose).toHaveBeenCalledWith(1)
  await wrapper.get('[role=tab]').trigger('keydown', { key: 'Delete' })
  expect(onClose).toHaveBeenCalledWith(0)
  expect(wrapper.emitted('update:modelValue')).toBeUndefined()
})

it('keeps the selected tab and its close action in view after a split resize', async () => {
  const disconnect = vi.fn()
  let resize: () => void = () => {}
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) {
      resize = callback
    }

    observe() {}
    disconnect = disconnect
  })
  try {
    const wrapper = mount(UiTabs, {
      props: { label: 'Documents', tabs, modelValue: 1, variant: 'workspace' },
      global: { mocks: { tt: (key: string) => key }, stubs: { UiIcon: true } }
    })
    await wrapper.vm.$nextTick()
    const list = wrapper.get('[role=tablist]').element
    vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(new DOMRect(30, 0, 120, 44))
    vi.spyOn(list.children[1]!, 'getBoundingClientRect').mockReturnValue(new DOMRect(130, 0, 100, 44))
    resize()
    expect(list.scrollLeft).toBe(80)
    wrapper.unmount()
    expect(disconnect).toHaveBeenCalledOnce()
  } finally {
    vi.unstubAllGlobals()
  }
})

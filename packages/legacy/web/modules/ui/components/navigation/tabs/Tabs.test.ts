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

it('keeps leading content, preview labels and zero statuses inside the selectable tab', async () => {
  const wrapper = mount(UiTabs, {
    props: {
      label: 'Documents',
      variant: 'workspace',
      tabs: [
        { value: 0, label: 'Preview', preview: true },
        { value: 1, label: 'Build', status: { text: 0 } },
        { value: 2, label: 'Checks', status: { text: 3, tone: 'danger', title: '3 errors' } }
      ]
    },
    slots: { leading: '<template #leading="{ tab }"><b>{{ tab.value }}</b></template>' },
    global: { mocks: { tt: (key: string) => key }, stubs: { UiIcon: true } }
  })
  const [preview, build, checks] = wrapper.findAll('[role=tab]')
  expect(preview!.get('.truncate.italic').text()).toBe('Preview')
  expect(build!.get('b').text()).toBe('1')
  expect(build!.get('.truncate').classes()).not.toContain('italic')
  expect(build!.get('.text-muted').text()).toBe('0')
  await checks!.get('[title="3 errors"].text-bad').trigger('click')
  expect(wrapper.emitted('update:modelValue')).toEqual([[2]])
  await preview!.get('.truncate').trigger('dblclick')
  expect(wrapper.emitted('doubleClick')).toEqual([[{ value: 0, label: 'Preview', preview: true }]])
  wrapper.unmount()
})

it('requires a fresh Delete press for each workspace tab', async () => {
  const wrapper = mount(UiTabs, {
    props: { label: 'Workspace', tabs, modelValue: 0, variant: 'workspace' },
    global: { mocks: { tt: (key: string) => key }, stubs: { UiIcon: true } }
  })
  const [first, second] = wrapper.findAll('[role=tab]')
  await first!.trigger('keydown', { key: 'Delete' })
  await second!.trigger('keydown', { key: 'Delete', repeat: true })
  await second!.trigger('keydown', { key: 'Delete', isComposing: true })
  expect(wrapper.emitted('close')).toEqual([[0]])
  await second!.trigger('keydown', { key: 'Delete' })
  expect(wrapper.emitted('close')).toEqual([[0], [1]])
  wrapper.unmount()
})

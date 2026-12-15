// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import UiPanel from './Panel.vue'

const global = {
  mocks: { tt: (key: string) => key },
  stubs: { UiIcon: true, UiIconButton: { props: ['label'], template: '<button>{{ label }}</button>' } }
}

it('keeps the same content mounted as the host changes available actions', async () => {
  const expand = vi.fn()
  const close = vi.fn()
  const wrapper = mount(UiPanel, {
    global,
    props: { label: 'Editor', controls: { expand, close } },
    slots: { actions: '<button>Save</button>', default: '<textarea />' }
  })
  const editor = wrapper.get('textarea').element
  expect(wrapper.findAll('button').map(b => b.text())).toEqual(['Save', 'Open full screen', 'Close'])
  await wrapper.findAll('button')[1]!.trigger('click')
  expect(expand).toHaveBeenCalledOnce()
  await wrapper.setProps({ controls: { close } })
  expect(wrapper.get('textarea').element).toBe(editor)
  await wrapper.findAll('button')[1]!.trigger('click')
  expect(close).toHaveBeenCalledOnce()
})

it('keeps the add action outside the tablist and omits unavailable commands', async () => {
  const wrapper = mount(UiPanel, {
    global,
    props: { label: 'Documents', addLabel: 'Create' },
    slots: { tabs: '<div role="tablist" aria-label="Tabs"><span role="tab">Notes</span></div>' }
  })
  expect(wrapper.get('[role=tablist]').attributes('aria-label')).toBe('Tabs')
  expect(wrapper.find('[role=tablist] button').exists()).toBe(false)
  expect(wrapper.findAll('button')).toHaveLength(1)
  await wrapper.get('button').trigger('click')
  expect(wrapper.emitted('add')).toHaveLength(1)
})

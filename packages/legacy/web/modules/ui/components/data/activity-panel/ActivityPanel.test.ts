// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import UiActivityPanel from './ActivityPanel.vue'

it('uses the owner’s activity predicate and clears finished rows without mutating the source', async () => {
  const pending = { id: 'waiting' }
  const items = [pending, { id: 'saved' }]
  const wrapper = mount(UiActivityPanel, {
    props: {
      title: 'Exports',
      items,
      isRunning: (item: { id: string }) => item.id === pending.id,
      empty: { title: 'No exports', description: 'Start an export.', icon: 'file' },
      stopLabel: 'Cancel export'
    },
    slots: { summary: '<template #summary="{ item }">{{ item.id }}</template>' },
    global: {
      mocks: { tt: (label: string) => label },
      stubs: {
        UiPanel: { template: '<div><slot name="actions" /><slot /></div>' },
        UiIconButton: { props: ['label'], template: '<button :aria-label="label" />' },
        UiEmpty: true,
        UiIcon: true
      }
    }
  })
  expect(wrapper.text()).toContain('saved')
  await wrapper.get('[aria-label="Cancel export"]').trigger('click')
  expect(wrapper.emitted('stop')).toEqual([[pending]])
  await wrapper.get('[aria-label="Clear finished"]').trigger('click')
  expect(wrapper.emitted('clear')).toHaveLength(1)
  expect(wrapper.text()).toContain('waiting')
  expect(wrapper.text()).not.toContain('saved')
  expect(items).toHaveLength(2)
  wrapper.unmount()
})

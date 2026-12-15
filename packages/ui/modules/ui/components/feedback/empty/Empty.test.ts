// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import UiEmpty from './Empty.vue'

it('keeps inline messages compact and renders details and actions when supplied', async () => {
  const wrapper = mount(UiEmpty, {
    props: { title: 'Nothing matches.' },
    slots: { default: '<button>Clear filters</button>' },
    global: { stubs: { UiIcon: true } }
  })
  expect(wrapper.findAll('p')).toHaveLength(1)
  expect(wrapper.find('ui-icon-stub').exists()).toBe(false)
  await wrapper.setProps({ icon: 'search', description: 'Try another keyword.' })
  expect(wrapper.get('ui-icon-stub').attributes('name')).toBe('search')
  expect(wrapper.text()).toContain('Try another keyword.')
  expect(wrapper.get('button').text()).toBe('Clear filters')
})

it('keeps panel messages scrollable and announces failures separately from recovery actions', async () => {
  const wrapper = mount(UiEmpty, {
    props: { title: 'Waiting for the host', variant: 'panel', tone: 'muted' },
    slots: { default: '<button>Retry</button>' },
    global: { stubs: { UiIcon: true } }
  })
  expect(wrapper.classes()).toContain('overflow-auto')
  expect(wrapper.get('p').classes()).not.toContain('text-strong')
  expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  await wrapper.setProps({ tone: 'error', title: 'Host disconnected' })
  expect(wrapper.get('[role="alert"]').text()).toBe('Host disconnected')
  expect(wrapper.get('button').text()).toBe('Retry')
  await wrapper.setProps({ tone: undefined })
  expect(wrapper.get('p').classes()).toContain('text-strong')
  expect(wrapper.find('[role="alert"]').exists()).toBe(false)
})

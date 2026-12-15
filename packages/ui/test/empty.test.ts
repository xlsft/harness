// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import UiEmpty from '../modules/ui/components/element/Empty.vue'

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

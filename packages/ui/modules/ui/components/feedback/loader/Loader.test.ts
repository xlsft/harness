// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import UiLoader from './Loader.vue'

it('keeps the startup mark fullscreen and uses a compact status inside content', async () => {
  const wrapper = mount(UiLoader, {
    global: {
      mocks: { tt: (label: string) => label },
      stubs: { UiIcon: true, UiMark: true }
    }
  })
  expect(wrapper.get('[role="status"]').attributes('aria-label')).toBe('Loading harness')
  expect(wrapper.find('ui-mark-stub').exists()).toBe(true)
  await wrapper.setProps({ variant: 'inline' })
  expect(wrapper.get('span[role="status"]').attributes('aria-label')).toBe('Loading')
  expect(wrapper.classes()).not.toContain('h-svh')
  expect(wrapper.find('ui-mark-stub').exists()).toBe(false)
  expect(wrapper.get('ui-icon-stub').attributes('name')).toBe('loading')
})

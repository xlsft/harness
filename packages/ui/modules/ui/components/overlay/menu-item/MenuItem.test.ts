// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import UiMenuItem from './MenuItem.vue'

it('keeps disabled commands inert and never submits the surrounding form', async () => {
  const onClick = vi.fn()
  const wrapper = mount(UiMenuItem, {
    props: { disabled: true, role: 'menuitemcheckbox', checked: true },
    attrs: { onClick },
    global: { stubs: { UiIcon: true, UiKeys: true } }
  })
  const button = wrapper.get('button')
  expect(button.attributes('type')).toBe('button')
  expect(button.attributes('aria-checked')).toBe('true')
  button.element.click()
  expect(onClick).not.toHaveBeenCalled()
  await wrapper.setProps({ disabled: false })
  button.element.click()
  expect(onClick).toHaveBeenCalledOnce()
})

it('keeps the label, explanation and radio selection in one keyboard target', async () => {
  const wrapper = mount(UiMenuItem, {
    props: { role: 'menuitemradio', checked: true, description: 'A separate machine for each session' },
    slots: { default: 'Cloud' },
    global: { stubs: { UiIcon: true } }
  })
  expect(wrapper.findAll('button')).toHaveLength(1)
  expect(wrapper.get('button').attributes('aria-checked')).toBe('true')
  expect(wrapper.text()).toContain('A separate machine for each session')
  await wrapper.setProps({ description: '' })
  expect(wrapper.text()).toBe('Cloud')
})

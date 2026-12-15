// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import UiInput from './Input.vue'

it('forwards field attributes, native keyboard events and focus to the input', async () => {
  const onKeydown = vi.fn()
  const wrapper = mount(UiInput, {
    attachTo: document.body,
    props: { type: 'search', icon: 'search', class: 'w-40' },
    attrs: { 'aria-label': 'Search issues', 'maxlength': 42, onKeydown },
    global: { stubs: { UiIcon: true } }
  })
  try {
    const input = wrapper.get('input')
    expect(wrapper.classes()).toContain('w-40')
    expect(input.attributes()).toMatchObject({ 'aria-label': 'Search issues', 'type': 'search', 'maxlength': '42' })
    expect(wrapper.find('ui-icon-stub').exists()).toBe(true)
    wrapper.vm.focus()
    expect(document.activeElement).toBe(input.element)
    await input.trigger('keydown', { key: 'Enter' })
    expect(onKeydown).toHaveBeenCalledOnce()
    await input.setValue('abc')
    expect(wrapper.emitted('update:modelValue')).toEqual([['abc']])
  } finally {
    wrapper.unmount()
  }
})

it('reflects external model updates and native disabled and readonly attributes', async () => {
  const wrapper = mount(UiInput, {
    props: { modelValue: 'old' },
    attrs: { readonly: true, disabled: true },
    global: { stubs: { UiIcon: true } }
  })
  await wrapper.setProps({ modelValue: 'new' })
  expect(wrapper.get('input').element).toMatchObject({ value: 'new', disabled: true, readOnly: true })
})

it('keeps regular form field sizing on the wrapper and password attributes on the input', () => {
  const wrapper = mount(UiInput, {
    props: { size: 'regular', type: 'password', class: 'w-full' },
    attrs: { autocomplete: 'new-password', required: true },
    global: { stubs: { UiIcon: true } }
  })
  expect(wrapper.classes()).toEqual(expect.arrayContaining(['h-8', 'w-full']))
  expect(wrapper.get('input').element).toMatchObject({ type: 'password', autocomplete: 'new-password', required: true })
})

it('keeps native numeric constraints and reports decimals, zero and empty drafts as strings', async () => {
  const wrapper = mount(UiInput, {
    props: { type: 'number', modelValue: '2' },
    attrs: { min: '0', step: '0.5' },
    global: { stubs: { UiIcon: true } }
  })
  const field = wrapper.get('input')
  expect(field.attributes()).toMatchObject({ type: 'number', min: '0', step: '0.5' })
  for (const value of ['1.5', '0', '']) await field.setValue(value)
  expect(wrapper.emitted('update:modelValue')).toEqual([['1.5'], ['0'], ['']])
})

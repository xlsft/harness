// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import UiTextarea from './Textarea.vue'

it('preserves whitespace when editing lists and replacing their contents', async () => {
  const wrapper = mount(UiTextarea, { props: { modelValue: 'one\ntwo' } })
  const field = wrapper.get('textarea')
  expect(field.element.value).toBe('one\ntwo')
  await field.setValue(' one\n\ntwo\n')
  expect(wrapper.emitted('update:modelValue')).toEqual([[' one\n\ntwo\n']])
  await wrapper.setProps({ modelValue: 'three\nfour' })
  expect(field.element.value).toBe('three\nfour')
})

it('forwards accessible names, field constraints and layout to the native textarea', async () => {
  const wrapper = mount(UiTextarea, {
    props: { size: 'sm' },
    attrs: { 'aria-label': 'Domains', 'class': 'max-w-sm', 'disabled': true, 'spellcheck': 'false', 'rows': 5 }
  })
  const field = wrapper.get('textarea')
  expect(field.classes()).toEqual(expect.arrayContaining(['max-w-sm', 'min-h-16']))
  expect(field.attributes()).toMatchObject({ 'aria-label': 'Domains', 'spellcheck': 'false', 'rows': '5' })
  expect(field.element.disabled).toBe(true)
  await wrapper.setProps({ size: 'regular' })
  expect(field.classes()).toContain('min-h-18')
})

// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import UiField from './Field.vue'

it('connects the caption to a single input and forwards native validation', async () => {
  const view = mount(UiField, {
    props: { label: 'Email' },
    attrs: { type: 'email', required: true, autocomplete: 'off' },
    global: { stubs: { UiIcon: true } }
  })
  const input = view.get<HTMLInputElement>('label input')
  expect(view.get('label').text()).toBe('Email')
  expect(input.attributes()).toMatchObject({ 'aria-label': 'Email', 'type': 'email', 'autocomplete': 'off' })
  expect(input.element.required).toBe(true)
  await input.setValue('test@example.org')
  expect(view.emitted('update:modelValue')).toEqual([['test@example.org']])
  await view.setProps({ compact: true })
  expect(view.text()).toBe('')
  expect(input.attributes('aria-label')).toBe('Email')
})

it('keeps multiline values and constraints on the textarea', async () => {
  const view = mount(UiField, { props: { label: 'Domains', multiline: true }, attrs: { rows: 4 } })
  const field = view.get('textarea')
  expect(field.attributes()).toMatchObject({ 'aria-label': 'Domains', 'rows': '4' })
  await field.setValue('example.org\nexample.net')
  expect(view.emitted('update:modelValue')).toEqual([['example.org\nexample.net']])
})

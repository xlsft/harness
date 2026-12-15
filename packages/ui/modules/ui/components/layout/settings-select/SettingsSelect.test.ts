// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import UiSettingsSelect from './SettingsSelect.vue'

it('keeps a distinct accessible name and forwards the selected string to its owner', async () => {
  const row = mount(UiSettingsSelect, {
    props: { label: 'Text size', modelValue: '14', options: [{ label: '14 px', value: '14' }] },
    global: { stubs: { UiSelect: true } }
  })
  const select = row.getComponent('ui-select-stub')
  expect(select.props('ariaLabel')).toBe('Text size')
  expect(select.props('modelValue')).toBe('14')
  select.vm.$emit('update:modelValue', '15')
  expect(row.emitted('update:modelValue')).toEqual([['15']])
  await row.setProps({ selectLabel: 'Interface text size', disabled: true })
  expect(select.props('ariaLabel')).toBe('Interface text size')
  expect(select.props('disabled')).toBe(true)
})

// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import UiSettingsToggle from './SettingsToggle.vue'

it('names the switch from its row and leaves updates with the caller', async () => {
  const row = mount(UiSettingsToggle, { props: { label: 'Notifications', description: 'After a task', modelValue: false } })
  const toggle = row.get('[role="switch"]')
  expect(toggle.attributes('aria-label')).toBe('Notifications')
  expect(row.get('.set-desc').text()).toBe('After a task')
  await toggle.trigger('click')
  expect(row.emitted('update:modelValue')).toEqual([[true]])
  await row.setProps({ modelValue: true })
  expect(toggle.attributes('aria-checked')).toBe('true')
})

it('retains formatted help and a specific switch name when managed', async () => {
  const row = mount(UiSettingsToggle, {
    props: { label: 'Only these', toggleLabel: 'Only listed servers', description: 'Fallback', disabled: true, modelValue: true },
    slots: { description: '<code>config.json</code>' }
  })
  const toggle = row.get('[role="switch"]')
  expect(toggle.attributes('aria-label')).toBe('Only listed servers')
  expect(row.get('.set-desc code').text()).toBe('config.json')
  expect(row.text()).not.toContain('Fallback')
  await toggle.trigger('click')
  expect(row.emitted('update:modelValue')).toBeUndefined()
})

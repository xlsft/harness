// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import UiPicker from './Picker.vue'

it('keeps compact trigger details and delegates custom content semantics', async () => {
  const picker = mount(UiPicker, {
    props: { label: 'Choose language', value: 'English', compact: true, detail: 'US', layout: 'wide' },
    slots: { default: '<span>Choices</span>' },
    global: {
      stubs: {
        UiIcon: true,
        UPopover: {
          props: ['open'],
          emits: ['update:open'],
          template: `<div @click="$emit('update:open', !open)"><slot /><slot v-if="open" name="content" /></div>`
        }
      }
    }
  })
  const trigger = picker.get('button[aria-label="Choose language"]')
  expect(trigger.text()).toContain('English· US')
  await trigger.trigger('click')
  expect(picker.emitted('update:open')).toEqual([[true]])
  expect(picker.get('[role="listbox"]').attributes('aria-label')).toBe('Choose language')
  await picker.setProps({ layout: 'custom' })
  expect(picker.find('[role="listbox"]').exists()).toBe(false)
  expect(picker.text()).toContain('Choices')
  picker.unmount()
})

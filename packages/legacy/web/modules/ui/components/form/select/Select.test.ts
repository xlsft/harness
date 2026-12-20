// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import type { UiSelectOption } from '../../../types'
import UiInput from '../input/Input.vue'
import UiSelect from './Select.vue'

afterEach(() => vi.unstubAllGlobals())

function mountSelect(options: UiSelectOption[]) {
  const tt = (message: string) => message
  for (const [name, value] of Object.entries({ computed, ref, watch, tt })) vi.stubGlobal(name, value)
  return mount(UiSelect, {
    props: { options },
    global: {
      mocks: { tt },
      components: { UiInput },
      stubs: {
        UiIcon: true,
        UPopover: {
          props: ['open'],
          emits: ['update:open'],
          template: `<div><div @click="$emit('update:open', !open)"><slot /></div><slot v-if="open" name="content" /></div>`
        }
      }
    }
  })
}

it('matches hidden keywords even in a small list of permitted options', async () => {
  const wrapper = mountSelect([
    { value: 'appearance', label: 'Appearance', keywords: 'theme colours' },
    { value: 'usage', label: 'Usage', keywords: 'cost' }
  ])
  await wrapper.get('button').trigger('click')
  await wrapper.get('input').setValue(' THEME ')
  expect(wrapper.findAll('[role=option]').map(option => option.text())).toEqual(['Appearance'])
  wrapper.unmount()
})

it('clears a dismissed search before reopening the select', async () => {
  const wrapper = mountSelect(Array.from({ length: 10 }, (_, index) => ({ value: String(index), label: String(index) })))
  const trigger = wrapper.get('button')
  await trigger.trigger('click')
  await wrapper.get('input').setValue('7')
  expect(wrapper.findAll('[role=option]')).toHaveLength(1)
  await trigger.trigger('click')
  await trigger.trigger('click')
  expect(wrapper.findAll('[role=option]')).toHaveLength(10)
  await wrapper.get('[role=option]').trigger('click')
  expect(wrapper.emitted('update:modelValue')).toEqual([['0']])
})

it('associates field help with the select button', async () => {
  const wrapper = mountSelect([{ value: 'a', label: 'A' }])
  await wrapper.setProps({ ariaDescribedby: 'field-help' })
  expect(wrapper.get('button').attributes('aria-describedby')).toBe('field-help')
  wrapper.unmount()
})

it('insets the selected option on all four sides', async () => {
  const wrapper = mountSelect([{ value: 'a', label: 'A' }])
  await wrapper.setProps({ modelValue: 'a' })
  await wrapper.get('button').trigger('click')
  expect(wrapper.get('[aria-selected=true]').element.parentElement?.classList.contains('p-1')).toBe(true)
  wrapper.unmount()
})

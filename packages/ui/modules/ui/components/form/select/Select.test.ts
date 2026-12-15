// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import UiInput from '../input/Input.vue'
import UiSelect from './Select.vue'

afterEach(() => vi.unstubAllGlobals())

it('clears a dismissed search before reopening the select', async () => {
  const tt = (message: string) => message
  for (const [name, value] of Object.entries({ computed, ref, watch, tt })) vi.stubGlobal(name, value)
  const wrapper = mount(UiSelect, {
    props: {
      options: Array.from({ length: 10 }, (_, index) => ({ value: String(index), label: String(index) }))
    },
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

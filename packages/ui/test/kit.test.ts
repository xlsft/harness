// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import UiSelect from '../modules/ui/components/form/Select.vue'
import UiIconButton from '../modules/ui/components/element/IconButton.vue'

afterEach(() => vi.unstubAllGlobals())

it('forwards disabled and pointer events to the button inside the tooltip', async () => {
  vi.stubGlobal('computed', computed)
  const onClick = vi.fn()
  const wrapper = mount(UiIconButton, {
    props: { icon: 'search', label: 'Search', pressed: false },
    attrs: { disabled: true, onClick },
    global: { stubs: { UiIcon: true, UTooltip: { template: '<div><slot /></div>' } } }
  })
  const button = wrapper.get('button')
  expect(button.attributes('aria-pressed')).toBe('false')
  expect(button.element.disabled).toBe(true)
  await button.trigger('click')
  expect(onClick).not.toHaveBeenCalled()
})

it('clears a dismissed search before reopening the select', async () => {
  const tt = (message: string) => message
  for (const [name, value] of Object.entries({ computed, ref, watch, tt })) vi.stubGlobal(name, value)
  const wrapper = mount(UiSelect, {
    props: {
      options: Array.from({ length: 10 }, (_, index) => ({ value: String(index), label: String(index) }))
    },
    global: {
      mocks: { tt },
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

it('keeps header icons, toggles and compact actions on the same native button', async () => {
  vi.stubGlobal('computed', computed)
  const onClick = vi.fn()
  const wrapper = mount(UiIconButton, {
    props: { icon: 'loading', label: 'Refreshing', size: 30, spin: true, white: true },
    attrs: { onClick, 'data-action': 'refresh' },
    global: { stubs: { UiIcon: true, UTooltip: { template: '<div><slot /></div>' } } }
  })
  const button = wrapper.get('button')
  expect(button.classes()).toContain('text-strong')
  expect(button.attributes('aria-pressed')).toBeUndefined()
  expect(button.attributes('data-action')).toBe('refresh')
  await button.trigger('click')
  expect(onClick).toHaveBeenCalledTimes(1)
  await wrapper.setProps({ size: 24, pressed: true })
  expect(button.classes()).toContain('size-6')
  expect(button.attributes('aria-pressed')).toBe('true')
  await wrapper.setProps({ variant: 'primary', disabled: true })
  expect(button.element.disabled).toBe(true)
  expect(button.classes()).toContain('text-disabled')
})

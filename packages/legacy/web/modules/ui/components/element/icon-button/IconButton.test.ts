// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import UiIconButton from './IconButton.vue'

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

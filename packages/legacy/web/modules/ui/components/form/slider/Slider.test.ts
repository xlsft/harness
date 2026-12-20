// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import UiSlider from './Slider.vue'

it('emits numbers within a nonzero range and disables a fixed range', async () => {
  const wrapper = mount(UiSlider, { props: { min: 64, max: 450, modelValue: 64, label: 'Disk', valueText: '64 GiB' } })
  const input = wrapper.get('input')
  expect(input.attributes('aria-valuetext')).toBe('64 GiB')
  expect(input.attributes('min')).toBe('64')
  await input.setValue('100')
  expect(wrapper.emitted('update:modelValue')).toEqual([[100]])
  await wrapper.setProps({ max: 64 })
  expect(input.element.disabled).toBe(true)
  expect(wrapper.html()).not.toContain('NaN')
})

it('limits the number of ticks without changing the input step', async () => {
  const wrapper = mount(UiSlider, { props: { min: 64, max: 450, modelValue: 64, label: 'Disk', ticks: 32 } })
  const marks = () => wrapper.findAll('[aria-hidden=true]').length
  expect(marks()).toBeGreaterThan(1)
  expect(marks()).toBeLessThanOrEqual(33)
  await wrapper.get('input').setValue('65')
  expect(wrapper.emitted('update:modelValue')).toEqual([[65]])
  await wrapper.setProps({ max: 64 })
  expect(marks()).toBe(0)
})

it('uses the theme foreground for each side of the thumb', async () => {
  const wrapper = mount(UiSlider, { props: { min: 0, max: 4, modelValue: 2, label: 'Volume', ticks: 4 } })
  const marks = wrapper.findAll('span.w-px')
  expect(marks[1]!.classes()).toContain('bg-on-accent')
  expect(marks[3]!.classes()).toContain('bg-strong')
  await wrapper.setProps({ modelValue: 4 })
  expect(marks[3]!.classes()).toContain('bg-on-accent')
})

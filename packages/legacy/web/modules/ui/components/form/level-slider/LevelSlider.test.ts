// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import UiLevelSlider from './LevelSlider.vue'

const levels = [{ id: 'b', label: 'First' }, { id: 'a', label: 'Second' }]
const global = { mocks: { tt: (text: string) => text } }

it('maps the native range to the caller’s order and marks the preferred choice', async () => {
  const wrapper = mount(UiLevelSlider, {
    props: { levels, modelValue: 'a', recommended: 'a', label: 'Quality' }, global
  })
  const range = wrapper.get('input[type="range"]')
  const ticks = wrapper.findAll('span.w-px')
  expect(ticks[0]!.classes()).toEqual(expect.arrayContaining(['bg-on-accent', 'opacity-45']))
  expect(ticks[1]!.classes()).toEqual(expect.arrayContaining(['bg-strong', 'opacity-90']))
  expect(range.attributes('aria-label')).toBe('Quality')
  expect(range.attributes('aria-valuetext')).toBe('Second · Recommended')
  expect((range.element as HTMLInputElement).value).toBe('1')
  await range.setValue('0')
  expect(wrapper.emitted('update:modelValue')).toEqual([['b']])
  await wrapper.setProps({ modelValue: 'b' })
  expect(ticks[0]!.classes()).toContain('bg-strong')
  expect(range.attributes('aria-valuetext')).toBe('First')
})

it('avoids invalid range bounds while levels load', async () => {
  const wrapper = mount(UiLevelSlider, { props: { levels: [], label: 'Quality', modelValue: 'b' }, global })
  expect(wrapper.find('input').exists()).toBe(false)
  await wrapper.setProps({ levels: levels.slice(0, 1) })
  expect(wrapper.get('input').attributes('max')).toBe('0')
  expect(wrapper.get('input').attributes('disabled')).toBeDefined()
  expect(wrapper.emitted('update:modelValue')).toBeUndefined()
})

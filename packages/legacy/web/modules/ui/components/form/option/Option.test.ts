// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import UiOption from './Option.vue'

it('selects radio choices by keyboard, skipping disabled choices and wrapping', async () => {
  const group = mount({
    components: { UiOption },
    data: () => ({ choice: 1 }),
    template: `<div role="radiogroup">
      <UiOption role="radio" :selected="choice === 1" label="First" @click="choice = 1" />
      <UiOption role="radio" disabled label="Second" />
      <UiOption role="radio" :selected="choice === 3" label="Third" @click="choice = 3" />
    </div>`
  }, { attachTo: document.body, global: { stubs: { UiIcon: true } } })
  const buttons = group.findAll('button')
  await buttons[0]!.trigger('keydown', { key: 'ArrowDown' })
  expect(document.activeElement).toBe(buttons[2]!.element)
  expect(buttons[2]!.attributes('aria-checked')).toBe('true')
  expect(buttons[2]!.attributes('aria-selected')).toBeUndefined()
  await buttons[2]!.trigger('keydown', { key: 'ArrowRight' })
  expect(buttons[0]!.attributes('aria-checked')).toBe('true')
  group.unmount()
})

it('preserves listbox labels, selection, and native disabled behavior', async () => {
  const onClick = vi.fn()
  const option = mount(UiOption, {
    props: { label: 'Folder', description: 'Location', value: 'main', selected: true },
    attrs: { onClick },
    global: { stubs: { UiIcon: true } }
  })
  expect(option.text()).toBe('FolderLocationmain')
  expect(option.attributes('aria-selected')).toBe('true')
  expect(option.attributes('aria-checked')).toBeUndefined()
  await option.trigger('click')
  await option.setProps({ disabled: true })
  await option.trigger('click')
  expect(onClick).toHaveBeenCalledOnce()
})

// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import UiDisclosureRow from './DisclosureRow.vue'

it('leaves selection to the owner and unmounts the editor when collapsed', async () => {
  const row = mount(UiDisclosureRow, {
    props: { expanded: false },
    slots: { summary: 'Reviewers', default: '<input>' },
    global: { stubs: { UiIcon: true } }
  })
  const trigger = row.get('button')
  expect(trigger.text()).toBe('Reviewers')
  expect(trigger.attributes('type')).toBe('button')
  await trigger.trigger('click')
  expect(row.emitted('toggle')).toEqual([[]])
  expect(trigger.attributes('aria-expanded')).toBe('false')
  expect(row.find('input').exists()).toBe(false)
  await row.setProps({ expanded: true })
  expect(trigger.attributes('aria-expanded')).toBe('true')
  await row.get('input').trigger('click')
  expect(row.emitted('toggle')).toHaveLength(1)
  await row.setProps({ expanded: false })
  expect(row.find('input').exists()).toBe(false)
})

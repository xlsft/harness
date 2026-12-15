// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import UiCard from '../modules/ui/components/layout/Card.vue'

it('keeps header, status, actions and group semantics on one card', async () => {
  const clicked = vi.fn()
  const card = mount(UiCard, {
    props: { title: 'Permission', icon: 'shield', status: 'Waiting', tone: 'accent' },
    attrs: { 'role': 'group', 'aria-label': 'Request' },
    slots: { default: 'Details', header: 'Host', trailing: 'Device', footer: '<button>Cancel</button>' },
    global: { stubs: { UiIcon: true } }
  })
  expect(card.attributes('aria-label')).toBe('Request')
  expect(card.classes()).toContain('border-accent')
  expect(card.text()).toBe('PermissionHostWaitingDeviceDetailsCancel')
  const action = card.get('button')
  action.element.addEventListener('click', clicked)
  await action.trigger('click')
  expect(clicked).toHaveBeenCalledOnce()
})

it('omits empty sections and leaves flush content unwrapped', () => {
  const card = mount(UiCard, {
    props: { variant: 'flush' },
    slots: { default: '<section>Body</section>' },
    global: { stubs: { UiIcon: true } }
  })
  expect(card.element.childElementCount).toBe(1)
  expect(card.element.firstElementChild?.tagName).toBe('SECTION')
})

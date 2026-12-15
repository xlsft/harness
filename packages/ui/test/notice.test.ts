// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import { expect, it, vi } from 'vitest'
import UiNotice from '../modules/ui/components/element/Notice.vue'

it('announces errors immediately and keeps the retry action interactive', async () => {
  const retry = vi.fn()
  const wrapper = mount(UiNotice, {
    props: { variant: 'error', appearance: 'outline' },
    global: { stubs: { UiIconButton: true } },
    slots: { default: () => ['Offline', h('button', { onClick: retry }, 'Retry')] }
  })
  expect(wrapper.get('[role=alert]').text()).toContain('Offline')
  expect(wrapper.classes()).toContain('border-bad')
  await wrapper.get('button').trigger('click')
  expect(retry).toHaveBeenCalledOnce()
  await wrapper.setProps({ variant: 'info' })
  expect(wrapper.attributes('role')).toBe('status')
  expect(wrapper.classes()).not.toContain('border-bad')
})

it('offers a labeled dismiss action only on request and waits for its owner to close', async () => {
  const wrapper = mount(UiNotice, {
    props: { variant: 'error' },
    slots: { default: 'Connection failed' },
    global: {
      stubs: {
        UiIconButton: {
          props: ['label'],
          template: '<button :aria-label="label" type="button" />'
        }
      }
    }
  })
  expect(wrapper.find('button').exists()).toBe(false)
  await wrapper.setProps({ dismissLabel: 'Dismiss' })
  await wrapper.get('button[aria-label="Dismiss"]').trigger('click')
  expect(wrapper.emitted('dismiss')).toEqual([[]])
  expect(wrapper.get('[role=alert]').text()).toBe('Connection failed')
})

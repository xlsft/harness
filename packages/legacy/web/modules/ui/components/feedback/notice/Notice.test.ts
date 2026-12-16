// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import { expect, it, vi } from 'vitest'
import UiNotice from './Notice.vue'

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
  expect(wrapper.classes()).toContain('items-center')
  expect(wrapper.classes()).not.toContain('items-start')
  await wrapper.get('button[aria-label="Dismiss"]').trigger('click')
  expect(wrapper.emitted('dismiss')).toEqual([[]])
  expect(wrapper.get('[role=alert]').text()).toBe('Connection failed')
})

it('keeps retry and dismiss independent in a panel bar', async () => {
  const retry = vi.fn()
  const wrapper = mount(UiNotice, {
    props: { variant: 'error', appearance: 'bar', dismissLabel: 'Dismiss' },
    slots: {
      default: 'Connection failed',
      actions: () => h('button', { onClick: retry }, 'Retry')
    },
    global: { stubs: { UiIconButton: true } }
  })
  expect(wrapper.get('[role=alert]').text()).toContain('Connection failed')
  expect(wrapper.find('ui-icon-button-stub').exists()).toBe(true)
  await wrapper.get('button').trigger('click')
  expect(retry).toHaveBeenCalledOnce()
  expect(wrapper.emitted('dismiss')).toBeUndefined()
  await wrapper.setProps({ variant: 'warning', dismissLabel: undefined })
  expect(wrapper.find('ui-icon-button-stub').exists()).toBe(false)
  expect(wrapper.get('[role=status]').text()).toContain('Retry')
})

// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import UiModal from './Modal.vue'

afterEach(() => document.body.replaceChildren())

it('contains keyboard focus and restores the opener on close', async () => {
  const opener = document.createElement('button')
  document.body.append(opener)
  opener.focus()
  const wrapper = mount(UiModal, {
    attachTo: document.body,
    props: { label: 'Tools', open: true, initialFocus: 'first' },
    slots: { default: '<button>First</button><button>Last</button>' },
    global: { stubs: { teleport: true } }
  })
  try {
    await flushPromises()
    const [first, last] = wrapper.findAll('button')
    expect(document.activeElement).toBe(first!.element)
    await first!.trigger('keydown', { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last!.element)
    await last!.trigger('keydown', { key: 'Tab' })
    expect(document.activeElement).toBe(first!.element)
    await wrapper.setProps({ open: false })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(document.activeElement).toBe(opener)
  } finally {
    wrapper.unmount()
  }
})

it('lets nested popovers consume Escape and distinguishes backdrop dismissal', async () => {
  const wrapper = mount(UiModal, {
    attachTo: document.body,
    props: { label: 'Tools', open: true },
    slots: { default: '<button>Action</button>' },
    global: { stubs: { teleport: true } }
  })
  try {
    await flushPromises()
    expect(document.activeElement).toBe(wrapper.get('[role=dialog]').element)
    const button = wrapper.get('button')
    const popup = document.createElement('div')
    popup.setAttribute('data-reka-popper-content-wrapper', '')
    document.body.append(popup)
    await button.trigger('keydown', { key: 'Escape' })
    popup.remove()
    await button.trigger('pointerdown')
    expect(wrapper.emitted('dismiss')).toBeUndefined()
    await button.trigger('keydown', { key: 'Escape' })
    await wrapper.get('.fixed').trigger('pointerdown')
    expect(wrapper.emitted('dismiss')).toEqual([['escape'], ['backdrop']])
  } finally {
    wrapper.unmount()
  }
})

it('uses a borderless full-window dialog for fullscreen previews', () => {
  const wrapper = mount(UiModal, {
    props: { label: 'Preview', placement: 'fullscreen', open: true },
    global: { stubs: { teleport: true } }
  })
  try {
    const dialog = wrapper.get('[role=dialog]')
    expect(dialog.classes()).toContain('size-full')
    expect(dialog.classes()).not.toContain('border')
    expect(dialog.attributes('aria-label')).toBe('Preview')
  } finally {
    wrapper.unmount()
  }
})

// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import UiMenu from './Menu.vue'

const global = {
  stubs: {
    UPopover: { name: 'UPopover', props: ['reference', 'content'], template: '<div><slot /><slot name="content" /></div>' },
    UiIconButton: true
  }
}

it('navigates commands in both directions and skips disabled items', async () => {
  const wrapper = mount(UiMenu, {
    attachTo: document.body,
    props: { label: 'Actions' },
    global,
    slots: { default: '<button role="menuitem">One</button><button disabled role="menuitem">Two</button><button role="menuitemradio">Three</button>' }
  })
  const buttons = wrapper.findAll('button')
  await buttons[0]!.trigger('keydown', { key: 'ArrowDown' })
  expect(document.activeElement).toBe(buttons[2]!.element)
  await buttons[2]!.trigger('keydown', { key: 'ArrowDown' })
  expect(document.activeElement).toBe(buttons[0]!.element)
  wrapper.unmount()
})

it('reanchors a context menu when the user targets another row', async () => {
  const wrapper = mount(UiMenu, { global, props: { label: 'Actions', point: { x: 24, y: 48 } } })
  const anchor = () => wrapper.getComponent({ name: 'UPopover' }).props('reference').getBoundingClientRect()
  expect(anchor().left).toBe(24)
  await wrapper.setProps({ point: { x: 72, y: 96 } })
  expect(anchor().top).toBe(96)
})

it('enters at the last command on ArrowUp and leaves horizontal arrows alone', async () => {
  const wrapper = mount(UiMenu, {
    attachTo: document.body,
    props: { label: 'Actions' },
    global,
    slots: { default: '<button role="menuitem">First</button><button role="menuitem">Last</button>' }
  })
  await wrapper.get('[role=menu]').trigger('keydown', { key: 'ArrowUp' })
  const [first, last] = wrapper.findAll('button')
  expect(document.activeElement).toBe(last!.element)
  await last!.trigger('keydown', { key: 'ArrowLeft' })
  expect(document.activeElement).toBe(last!.element)
  await last!.trigger('keydown', { key: 'Home' })
  expect(document.activeElement).toBe(first!.element)
  await first!.trigger('keydown', { key: 'End' })
  expect(document.activeElement).toBe(last!.element)
  wrapper.unmount()
})

it('defers focus for selection menus until the user navigates by keyboard', async () => {
  const wrapper = mount(UiMenu, {
    attachTo: document.body,
    props: { label: 'Selection', open: true, preserveFocus: true, point: { x: 30, y: 50 } },
    global,
    slots: { default: '<button role="menuitem">Copy</button>' }
  })
  const popover = wrapper.getComponent({ name: 'UPopover' })
  const event = new Event('openAutoFocus', { cancelable: true })
  popover.props('content').onOpenAutoFocus(event)
  expect(event.defaultPrevented).toBe(true)
  const editor = document.createElement('textarea')
  document.body.append(editor)
  editor.focus()
  editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  expect(document.activeElement).toBe(editor)
  editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
  editor.remove()
  expect(document.activeElement).toBe(wrapper.get('button').element)
  await wrapper.setProps({ preserveFocus: false })
  const regular = new Event('openAutoFocus', { cancelable: true })
  popover.props('content').onOpenAutoFocus(regular)
  expect(regular.defaultPrevented).toBe(false)
  wrapper.unmount()
})

it('keeps the parent visible while crossing the gap and handles keyboard return', async () => {
  vi.useFakeTimers()
  const wrapper = mount(UiMenu, {
    attachTo: document.body,
    props: { label: 'More', submenu: { icon: 'more' } },
    global: {
      stubs: {
        UiMenuItem: { template: '<button role="menuitem"><slot /></button>' },
        UPopover: { name: 'UPopover', props: ['open', 'reference', 'content'], template: '<div v-if="open"><slot name="content" /></div>' }
      }
    },
    slots: { default: '<button role="menuitem">Child</button>' }
  })
  try {
    const trigger = wrapper.get('button')
    await trigger.trigger('pointerenter')
    const popover = wrapper.getComponent({ name: 'UPopover' })
    expect(popover.props('reference')).toBe(trigger.element)
    expect(popover.props('content')).toMatchObject({ side: 'right', align: 'start', prioritizePosition: true })
    expect(wrapper.findAll('button')).toHaveLength(2)
    await trigger.trigger('pointerleave')
    await wrapper.get('[role=menu]').trigger('pointerenter')
    await vi.advanceTimersByTimeAsync(500)
    expect(wrapper.findAll('button')).toHaveLength(2)
    await trigger.trigger('keydown', { key: 'ArrowRight' })
    const child = wrapper.get('[role=menu] button')
    expect(document.activeElement).toBe(child.element)
    await child.trigger('keydown', { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(trigger.element)
    expect(wrapper.findAll('button')).toHaveLength(1)
    await trigger.trigger('pointerenter')
    await trigger.trigger('pointerleave')
    await vi.advanceTimersByTimeAsync(500)
    expect(wrapper.findAll('button')).toHaveLength(1)
  } finally {
    wrapper.unmount()
    vi.useRealTimers()
  }
})

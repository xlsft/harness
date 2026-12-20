// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { PopoverContent, PopoverRoot, PopoverTrigger } from 'reka-ui'
import UiMenuItem from '../../overlay/menu-item/MenuItem.vue'
import UiPanel from './Panel.vue'

const global = {
  mocks: { tt: (key: string) => key },
  stubs: { UiIcon: true, UiIconButton: { props: ['label'], template: '<button>{{ label }}</button>' } }
}

it('keeps the same content mounted as the host changes available actions', async () => {
  const expand = vi.fn()
  const close = vi.fn()
  const wrapper = mount(UiPanel, {
    global,
    props: { label: 'Editor', controls: { expand, close } },
    slots: { actions: '<button>Save</button>', default: '<textarea />' }
  })
  const editor = wrapper.get('textarea').element
  expect(wrapper.findAll('button').map(b => b.text())).toEqual(['Save', 'Open full screen', 'Close'])
  await wrapper.findAll('button')[1]!.trigger('click')
  expect(expand).toHaveBeenCalledOnce()
  await wrapper.setProps({ controls: { close } })
  expect(wrapper.get('textarea').element).toBe(editor)
  await wrapper.findAll('button')[1]!.trigger('click')
  expect(close).toHaveBeenCalledOnce()
})

it('keeps the add action outside the tablist and omits unavailable commands', async () => {
  const wrapper = mount(UiPanel, {
    global,
    props: { label: 'Documents', addLabel: 'Create' },
    slots: { tabs: '<div role="tablist" aria-label="Tabs"><span role="tab">Notes</span></div>' }
  })
  expect(wrapper.get('[role=tablist]').attributes('aria-label')).toBe('Tabs')
  expect(wrapper.find('[role=tablist] button').exists()).toBe(false)
  expect(wrapper.findAll('button')).toHaveLength(1)
  await wrapper.get('button').trigger('click')
  expect(wrapper.emitted('add')).toHaveLength(1)
})

it('aligns the narrow title row and its tab divider with the standard header height', () => {
  const wrapper = mount(UiPanel, {
    global,
    props: { label: 'Side chat', controls: { close: vi.fn() } },
    slots: { tabs: '<button role="tab">Side chat</button>' }
  })
  const header = wrapper.get('[data-panel-header]')
  expect(header.classes()).toContain('h-11')
  expect(header.get('button[role=tab]').element.parentElement?.classList).toContain('@max-xs/panel:has-[button]:border-t')
  expect(header.get('button:not([role])').element.parentElement?.classList).toContain('@max-xs/panel:min-h-[calc(--spacing(11)-1px)]')
})

it('places toolbar controls outside the drag handle before panel content', () => {
  const wrapper = mount(UiPanel, {
    global,
    props: { label: 'Preview' },
    slots: { toolbar: '<input aria-label="Address" />', default: '<main />' }
  })
  const header = wrapper.get('[data-panel-header]').element
  expect(header.nextElementSibling).toBe(wrapper.get('input').element.parentElement)
  expect(header.nextElementSibling?.nextElementSibling).toBe(wrapper.get('main').element)
})

it('keeps refresh before custom actions and host controls as availability changes', async () => {
  const wrapper = mount(UiPanel, {
    global,
    props: { label: 'Preview', refresh: { label: 'Replay' }, controls: { close: vi.fn() } },
    slots: { actions: '<button>History</button>', default: '<iframe />' }
  })
  const frame = wrapper.get('iframe').element
  const buttons = () => wrapper.findAll('button').map(button => button.text())
  expect(buttons()).toEqual(['Replay', 'History', 'Close'])
  await wrapper.get('button').trigger('click')
  expect(wrapper.emitted('refresh')).toEqual([[]])

  await wrapper.setProps({ refresh: { label: 'Replay', pending: true, disabled: true } })
  expect(wrapper.get('button').attributes('aria-busy')).toBe('true')
  expect(wrapper.get('button').element.disabled).toBe(true)
  await wrapper.get('button').trigger('click')
  expect(wrapper.emitted('refresh')).toHaveLength(1)

  await wrapper.setProps({ refresh: undefined })
  expect(buttons()).toEqual(['History', 'Close'])
  expect(wrapper.get('iframe').element).toBe(frame)
})

it('opts into wrapping both the header and action group without remounting content', async () => {
  const wrapper = mount(UiPanel, {
    global,
    props: { label: 'Editor', title: 'Report' },
    slots: { actions: '<button>Save</button>', default: '<iframe />' }
  })
  const header = wrapper.get('[data-panel-header]')
  const actions = wrapper.get('button').element.parentElement!
  const frame = wrapper.get('iframe').element
  expect(header.classes()).toContain('h-11')
  expect(actions.classList.contains('flex-wrap')).toBe(false)
  await wrapper.setProps({ wrapActions: true })
  expect(header.classes()).toContain('flex-wrap')
  expect(actions.classList.contains('flex-wrap')).toBe(true)
  expect(wrapper.get('iframe').element).toBe(frame)
})

it('places a controlled menu between feature actions and host controls without replacing content', async () => {
  const wrapper = mount(UiPanel, {
    global: {
      ...global,
      stubs: {
        ...global.stubs,
        UiMenu: {
          props: ['open', 'label'],
          template: `<button @click="$emit('update:open', !open)">{{ label }}</button><div v-if="open"><slot /></div>`
        }
      }
    },
    props: { label: 'Editor', controls: { close: vi.fn() } },
    slots: { actions: '<button>Save</button>', menu: '<button>Wrap lines</button>', default: '<textarea />' }
  })
  const editor = wrapper.get('textarea').element
  const buttons = () => wrapper.findAll('button').map(button => button.text())
  expect(buttons()).toEqual(['Save', 'Close'])
  await wrapper.setProps({ menuLabel: 'Editor settings', menuOpen: true })
  expect(buttons()).toEqual(['Save', 'Editor settings', 'Wrap lines', 'Close'])
  await wrapper.findAll('button')[1]!.trigger('click')
  expect(wrapper.emitted('update:menuOpen')).toEqual([[false]])
  await wrapper.setProps({ menuOpen: false })
  expect(buttons()).toEqual(['Save', 'Editor settings', 'Close'])
  expect(wrapper.get('textarea').element).toBe(editor)
})

it('owns an uncontrolled menu, skips disabled commands and restores trigger focus on Escape', async () => {
  const wrapper = mount(UiPanel, {
    attachTo: document.body,
    global: {
      ...global,
      components: {
        UiMenuItem,
        UPopover: {
          components: { PopoverRoot, PopoverTrigger, PopoverContent },
          props: ['open'],
          emits: ['update:open'],
          template: `<PopoverRoot :open="open" @update:open="$emit('update:open', $event)">
            <PopoverTrigger as-child><slot /></PopoverTrigger>
            <PopoverContent><slot name="content" /></PopoverContent>
          </PopoverRoot>`
        }
      }
    },
    props: { label: 'Editor', menuLabel: 'Editor settings' },
    slots: {
      menu: `<UiMenuItem>First</UiMenuItem>
        <UiMenuItem disabled>Unavailable</UiMenuItem>
        <UiMenuItem role="menuitemcheckbox">Last</UiMenuItem>`
    }
  })
  try {
    const trigger = wrapper.get('button')
    trigger.element.focus()
    await trigger.trigger('click')
    const [first, disabled, last] = wrapper.findAll<HTMLButtonElement>('[role^=menuitem]')
    await vi.waitFor(() => expect(document.activeElement).toBe(first!.element))
    expect(disabled!.element.disabled).toBe(true)
    await first!.trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(last!.element)
    await last!.trigger('keydown', { key: 'Escape' })
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger.element))
    expect(wrapper.find('[role=menu]').exists()).toBe(false)
    expect(wrapper.emitted('update:menuOpen')).toEqual([[true], [false]])
  } finally {
    wrapper.unmount()
  }
})

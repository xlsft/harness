// @vitest-environment happy-dom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Header from '~/components/session/Header.vue'
import ComposerTools from '~/components/composer/Tools.vue'
import { createSessionState } from '~/lib/session/reducer'
import { tt } from '~~/modules/locales/runtime'
import UiMenu from '~~/modules/ui/components/overlay/menu/Menu.vue'
import UiMenuItem from '~~/modules/ui/components/overlay/menu-item/MenuItem.vue'

const desktop = vi.hoisted(() => vi.fn(() => true))
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: desktop }))

enableAutoUnmount(afterEach)
afterEach(() => {
  desktop.mockReset()
  vi.unstubAllGlobals()
})

function mountTools(remote = false) {
  const session = reactive(createSessionState('one'))
  session.meta.remote = remote
  const togglePane = vi.fn()
  const open = vi.fn()
  const setKeepAwake = vi.fn()
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  vi.stubGlobal('useSessionStore', () => ({
    sessions: { one: session }, currentId: 'one', remoteControl: {}, setKeepAwake, quietly: vi.fn()
  }))
  vi.stubGlobal('useDeviceStore', () => ({ canRecord: true }))
  vi.stubGlobal('useDemoRecordingPicker', () => ({ open }))
  vi.stubGlobal('usePanes', () => ({ menu: ref('tools'), isOpen: (pane: string) => pane === 'terminal', togglePane }))
  const wrapper = mount(Header, {
    attachTo: document.body,
    props: { session },
    global: {
      components: { ComposerTools, UiMenu, UiMenuItem },
      stubs: {
        UiIcon: true, UiKeys: true, UiIconButton: true,
        UPopover: {
          props: ['open'],
          template: '<div><slot /><slot v-if="open" name="content" /></div>'
        }
      },
      mocks: { tt }
    }
  })
  function item(label: string) {
    const button = wrapper.findAll('button').find(row => row.text().startsWith(label))
    if (!button) throw new Error(`Missing tool: ${label}`)
    return button
  }
  return { wrapper, item, session, togglePane, open, setKeepAwake }
}

it('shows current panes and shortcuts, closing on selection', async () => {
  const { wrapper, item, togglePane } = mountTools()
  const terminal = item('Terminal')
  expect(terminal.attributes('role')).toBe('menuitemcheckbox')
  expect(terminal.attributes('aria-checked')).toBe('true')
  expect(terminal.get('ui-keys-stub').attributes('keys')).toBe('meta+j')
  expect(item('Files').attributes('aria-checked')).toBe('false')
  await terminal.trigger('click')
  expect(togglePane).toHaveBeenCalledWith('terminal')
  expect(wrapper.find('[role=menu]').exists()).toBe(false)
})

it('opens recording for the active local session', async () => {
  const { wrapper, item, open } = mountTools()
  const record = item('Record a demo')
  expect(record.attributes('role')).toBe('menuitem')
  await record.trigger('click')
  expect(open).toHaveBeenCalledWith('one')
  expect(wrapper.find('[role=menu]').exists()).toBe(false)
})

it('keeps one awake control open and reflects the confirmed state', async () => {
  const { wrapper, item, setKeepAwake, session } = mountTools()
  const awake = item('Keep computer awake')
  expect(awake.find('button').exists()).toBe(false)
  expect(awake.attributes('role')).toBe('menuitemcheckbox')
  await awake.trigger('click')
  expect(setKeepAwake).toHaveBeenCalledExactlyOnceWith('one', true)
  expect(wrapper.find('[role=menu]').exists()).toBe(true)
  expect(awake.attributes('aria-checked')).toBe('false')
  session.meta.keepAwake = true
  await nextTick()
  expect(awake.attributes('aria-checked')).toBe('true')
})

it('hides device tools when viewing a remote session without control', () => {
  const { wrapper } = mountTools(true)
  expect(wrapper.text()).not.toMatch(/Record a demo|Keep computer awake|iOS Simulator/)
})

it('navigates the single tools menu from the keyboard', async () => {
  const { wrapper, item } = mountTools()
  expect(wrapper.findAll('[role=menu]')).toHaveLength(1)
  await item('Terminal').trigger('keydown', { key: 'End' })
  expect(document.activeElement).toBe(item('Keep computer awake').element)
  await item('Keep computer awake').trigger('keydown', { key: 'ArrowDown' })
  expect(document.activeElement).toBe(wrapper.get('[role=menuitemcheckbox]').element)
})

it('shows the browser awake control only when relay is enabled for the local session', async () => {
  desktop.mockReturnValue(false)
  const { wrapper, session, item } = mountTools()
  session.meta.relayEnabled = false
  await nextTick()
  expect(wrapper.text()).not.toContain('Keep computer awake')
  session.meta.relayEnabled = true
  await nextTick()
  expect(item('Keep computer awake').attributes('aria-checked')).toBe('false')
})

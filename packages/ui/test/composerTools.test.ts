// @vitest-environment happy-dom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { computed, nextTick, reactive } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Tools from '~/components/composer/Tools.vue'
import { createSessionState } from '~/lib/session/reducer'
import { keepAwakeAvailable } from '~/utils/keepAwake'
import { tt } from '~~/modules/locales/runtime'
import UiMenuItem from '~~/modules/ui/components/overlay/menu-item/MenuItem.vue'

vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => true }))

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

function mountTools(remote = false) {
  const session = reactive(createSessionState('one'))
  session.meta.remote = remote
  const togglePane = vi.fn()
  const open = vi.fn()
  const setKeepAwake = vi.fn()
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('keepAwakeAvailable', keepAwakeAvailable)
  vi.stubGlobal('useSessionStore', () => ({
    sessions: { one: session }, currentId: 'one', remoteControl: {}, setKeepAwake, quietly: vi.fn()
  }))
  vi.stubGlobal('useDeviceStore', () => ({ canRecord: true }))
  vi.stubGlobal('useDemoRecordingPicker', () => ({ open }))
  vi.stubGlobal('usePanes', () => ({ isOpen: (pane: string) => pane === 'terminal', togglePane }))
  const wrapper = mount(Tools, {
    global: {
      components: { UiMenuItem },
      stubs: { UiIcon: true, UiKeys: true },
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
  expect(wrapper.emitted('select')).toHaveLength(1)
})

it('opens recording for the active local session', async () => {
  const { wrapper, item, open } = mountTools()
  const record = item('Record a demo')
  expect(record.attributes('role')).toBe('menuitem')
  await record.trigger('click')
  expect(open).toHaveBeenCalledWith('one')
  expect(wrapper.emitted('select')).toHaveLength(1)
})

it('keeps one awake control open and reflects the confirmed state', async () => {
  const { wrapper, item, setKeepAwake, session } = mountTools()
  const awake = item('Keep computer awake')
  expect(awake.find('button').exists()).toBe(false)
  expect(awake.attributes('role')).toBe('menuitemcheckbox')
  await awake.trigger('click')
  expect(setKeepAwake).toHaveBeenCalledExactlyOnceWith('one', true)
  expect(wrapper.emitted('select')).toBeUndefined()
  expect(awake.attributes('aria-checked')).toBe('false')
  session.meta.keepAwake = true
  await nextTick()
  expect(awake.attributes('aria-checked')).toBe('true')
})

it('hides device tools when viewing a remote session without control', () => {
  const { wrapper } = mountTools(true)
  expect(wrapper.text()).not.toMatch(/Record a demo|Keep computer awake|iOS Simulator/)
})

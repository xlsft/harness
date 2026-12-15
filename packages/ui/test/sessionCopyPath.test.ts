// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import GroupMenu from '~/components/session/GroupMenu.vue'
import SessionMenu from '~/components/session/Menu.vue'
import { createSessionState } from '~/lib/session/reducer'
import { tt } from '~~/modules/locales/runtime'
import UiMenuItem from '~~/modules/ui/components/overlay/menu-item/MenuItem.vue'

vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => false }))

afterEach(() => vi.unstubAllGlobals())

it.each(['group', 'session'])('closes the %s menu and only reports a clipboard error once', async (source) => {
  const session = createSessionState('s')
  session.meta.cwd = '/session'
  const path = source === 'session' ? session.meta.cwd : '/folder'
  const add = vi.fn()
  const writeText = vi.fn().mockRejectedValueOnce(new Error(path))
  const dependencies = {
    tt, computed, onBeforeUnmount, ref, watch,
    navigator: { clipboard: { writeText } },
    useSessionStore: () => ({ sessions: {} }),
    useLibraryStore: () => ({}),
    useMoveSession: () => ref(''),
    useRoute: () => ({}),
    useToast: () => ({ add })
  }
  for (const [name, value] of Object.entries(dependencies)) vi.stubGlobal(name, value)
  const global = {
    mocks: { tt },
    components: { UiMenuItem },
    stubs: {
      UiMenu: { template: '<div><slot /></div>' },
      UiIcon: true, UiKeys: true, UPopover: true
    }
  }
  const wrapper = source === 'session'
    ? mount(SessionMenu, { global, props: { open: true, session } })
    : mount(GroupMenu, { global, props: { open: true, name: 'Group', folder: path, projects: [], links: [] } })

  await wrapper.findAll('button').find(button => button.text() === 'Copy path')!.trigger('click')
  await flushPromises()
  expect(wrapper.emitted('update:open')).toEqual([[false]])
  expect(writeText).toHaveBeenCalledWith(path)
  expect(add).toHaveBeenCalledTimes(1)
  expect(add).toHaveBeenCalledWith({
    title: 'Could not copy', description: 'The clipboard is not available here.', color: 'error'
  })
  wrapper.unmount()
})

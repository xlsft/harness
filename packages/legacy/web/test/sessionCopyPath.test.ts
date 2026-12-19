// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { FolderProjectSchema } from '~/gen/harness/agent/v1/trackers_pb'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '~/stores/session.store'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import GroupMenu from '~/components/session/GroupMenu.vue'
import SessionRowMenu from '~/components/session/RowMenu.vue'
import SessionMenu from '~/components/session/Menu.vue'
import { useSessionTargets, useSidebarMenu } from '~/composables/session/useSidebarMenu'
import { ExportFormat } from '~/lib/library/types'
import { createSessionState } from '~/lib/session/reducer'
import { tt } from '~~/modules/locales/runtime'
import UiMenuItem from '~~/modules/ui/components/overlay/menu-item/MenuItem.vue'

const host = vi.hoisted(() => ({
  isDesktop: vi.fn(() => false), openExternal: vi.fn(), revealInFolder: vi.fn()
}))
const saveFile = vi.hoisted(() => vi.fn())
vi.mock('~~/modules/platform/desktop', () => host)
vi.mock('~/lib/download', () => ({ saveFile }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it.each(['group', 'session'])('closes the %s menu and only reports a clipboard error once', async (source) => {
  const session = createSessionState('s')
  session.meta.cwd = '/session'
  const path = source === 'session' ? session.meta.cwd : '/parent/folder'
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
    components: { UiMenuItem, SessionRowMenu },
    stubs: {
      UiMenu: { template: '<div><slot /></div>' },
      UiIcon: true, UiKeys: true, UPopover: { template: '<div><slot/><slot name="content"/></div>' }
    }
  }
  const wrapper = source === 'session'
    ? mount(SessionMenu, { global, props: { open: true, session } })
    : mount(GroupMenu, { global, props: { open: true, name: 'Group', folder: path, projects: [], links: [] } })

  if (source === 'group') {
    const link = (folder: string) => create(FolderProjectSchema, { folder, projectId: 'Team' })
    await wrapper.setProps({ links: [link('/parent')] })
    expect(wrapper.text()).not.toContain('Unlink')
    await wrapper.setProps({ links: [link(path)] })
    expect(wrapper.text()).toContain('Unlink')
  }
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

it.each(['group', 'session'] as const)('reveals the current desktop path and reports a failed %s action', async (kind) => {
  const add = vi.fn()
  vi.stubGlobal('useToast', () => ({ add }))
  host.isDesktop.mockReturnValue(true)
  host.revealInFolder.mockRejectedValueOnce(new Error('[unavailable] Folder unavailable'))
  const open = ref(true)
  const folder = ref('/old')
  const { run, folderActions } = useSidebarMenu(open, kind, () => folder.value)
  expect(folderActions.value.map(item => item.icon)).toEqual(['folder', 'copy'])
  folder.value = '/new'
  const action = run(folderActions.value[0]!.run)
  expect(open.value).toBe(false)
  await action
  expect(host.revealInFolder).toHaveBeenCalledWith('/new')
  expect(add).toHaveBeenCalledExactlyOnceWith({
    title: 'Could not update the ' + kind, description: 'Folder unavailable', color: 'error'
  })
})

it('opens a clean session link only in the browser and uses the current row for export', async () => {
  const toast = { add: vi.fn() }
  const file = { name: 'session.jsonl', content: new Uint8Array([1, 2]) }
  const exportSession = vi.fn().mockResolvedValue(file)
  vi.stubGlobal('useToast', () => toast)
  vi.stubGlobal('useLibraryStore', () => ({ exportSession }))
  vi.stubGlobal('window', { location: { href: 'https://app.test/sub/?new=1#preview' } })
  const id = ref('old')
  const openHere = vi.fn()
  const { openTargets, exportTargets } = useSessionTargets(id, openHere)
  expect(openTargets.value.map(t => t.label)).toEqual(['This window', 'New tab'])
  id.value = 'a&b'
  await openTargets.value[1]!.run()
  expect(host.openExternal).toHaveBeenCalledWith('https://app.test/sub/?session=a%26b')
  await exportTargets.value[1]!.run()
  expect(exportSession).toHaveBeenCalledWith({ sessionId: 'a&b', format: ExportFormat.JSONL })
  expect(saveFile).toHaveBeenCalledWith(file.name, expect.any(Function), toast)
  await expect(saveFile.mock.calls[0]![1]()).resolves.toBe(file.content)
  host.isDesktop.mockReturnValue(true)
  expect(useSessionTargets(id, openHere).openTargets.value).toEqual([{ label: 'This window', run: openHere }])
})

it('requires a distinct second activation to delete a session from the visible menu', async () => {
  const session = createSessionState('session')
  setActivePinia(createPinia())
  const store = useSessionStore()
  store.sessions.session = session
  const deleteSession = vi.spyOn(store, 'deleteSession').mockResolvedValue(undefined)
  for (const [name, value] of Object.entries({
    tt, computed, onBeforeUnmount, ref, watch,
    useSessionStore,
    useLibraryStore: () => ({}),
    useMoveSession: () => ref(''),
    useRoute: () => ({}),
    useToast: () => ({ add: vi.fn() })
  })) vi.stubGlobal(name, value)
  const wrapper = mount(SessionMenu, {
    props: { open: false, session },
    global: {
      mocks: { tt },
      components: { UiMenuItem, SessionRowMenu },
      stubs: {
        UiMenu: { template: '<div><slot name="trigger" /><slot /></div>' },
        UiIcon: true, UiKeys: true, UPopover: true
      }
    }
  })
  try {
    expect(wrapper.text()).not.toContain('Copy path')
    expect(wrapper.text()).not.toContain('Show in Finder')
    Object.defineProperty(wrapper.get('button').element, 'offsetParent', { value: document.body })
    await wrapper.setProps({ open: true })
    const press = (options: KeyboardEventInit = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ...options }))
    press()
    press({ repeat: true })
    press({ isComposing: true })
    await flushPromises()
    expect(deleteSession).not.toHaveBeenCalled()
    await wrapper.findAll('button').find(row => row.text().includes('Delete for good?'))!.trigger('click')
    expect(deleteSession).toHaveBeenCalledExactlyOnceWith('session')
  } finally {
    wrapper.unmount()
  }
})

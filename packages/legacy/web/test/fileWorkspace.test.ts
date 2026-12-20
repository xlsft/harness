// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, ref, useTemplateRef } from 'vue'
import FilesPane from '~/components/files/Pane.vue'
import UiPanel from '~~/modules/ui/components/layout/panel/Panel.vue'
import UiMenuItem from '~~/modules/ui/components/overlay/menu-item/MenuItem.vue'
import { tt } from '~~/modules/locales/runtime'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useFileWorkspace } from '~/composables/files/useFileWorkspace'
import { useWorkingFolder } from '~/composables/session/useWorkingFolder'
import type { FileRoot } from '~/lib/files/types'
import { createSessionState } from '~/lib/session/reducer'

const files = { roots: vi.fn(), list: vi.fn(), read: vi.fn() }
const environment = { changeFolder: vi.fn() }
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => ({ version: 1 }) }))
vi.mock('~/stores/files.store', () => ({ useFilesStore: () => files }))
vi.mock('~/stores/environment.store', () => ({ useEnvironmentStore: () => environment }))
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => false, openWithDefaultApp: vi.fn(), revealInFolder: vi.fn() }))

enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.stubGlobal('useState', (_: string, init: () => unknown) => ref(init()))
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  files.list.mockResolvedValue({ entries: [] })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  localStorage.removeItem('harness-files-settings')
})

function createWorkspace() {
  const sessions = ref({
    first: createSessionState('first', { cwd: '/one' }),
    second: createSessionState('second', { cwd: '/two' })
  })
  const active = ref<keyof typeof sessions.value>('first')
  const current = computed(() => sessions.value[active.value])
  const moved = Promise.withResolvers<undefined>()
  environment.changeFolder.mockImplementation(async (id: keyof typeof sessions.value, cwd: string) => {
    await moved.promise
    sessions.value[id] = createSessionState(id, { cwd })
  })
  files.roots.mockImplementation((id: keyof typeof sessions.value) => {
    const path = sessions.value[id].meta.cwd
    return [{ path, name: path, gitRoot: '' }]
  })
  let workspace!: ReturnType<typeof useFileWorkspace>
  let details!: ReturnType<typeof useWorkingFolder>
  mount({
    setup() {
      workspace = useFileWorkspace(() => current.value)
      details = useWorkingFolder(() => current.value.meta)
      return () => null
    }
  })
  return { active, current, workspace, details, moved }
}

it('replaces expanded directories when Details moves the open session', async () => {
  const { details, workspace, moved } = createWorkspace()
  await flushPromises()
  workspace.expand('/one/src')
  await details.pick('change')
  const moving = details.choose('/new')
  moved.resolve(undefined)
  await moving
  await flushPromises()
  expect(files.roots).toHaveBeenCalledTimes(2)
  expect(workspace.roots.value[0]?.path).toBe('/new')
  expect(workspace.vs.value.expanded).toEqual(['/new'])
  expect(files.list.mock.calls.map(([, path]) => path)).toEqual(['/one', '/one/src', '/new'])
})

it('ignores a late root listing after the same session reports a different cwd', async () => {
  const delayed = Promise.withResolvers<FileRoot[]>()
  files.roots.mockReturnValueOnce(delayed.promise)
  const { current, workspace } = createWorkspace()
  current.value.meta.cwd = '/new'
  await flushPromises()
  delayed.resolve([{ path: '/old', name: 'old', gitRoot: '' }])
  await flushPromises()
  expect(workspace.roots.value[0]?.path).toBe('/new')
  expect(files.list.mock.calls.map(([, path]) => path)).toEqual(['/new'])
})

it('leaves the active session alone and reopens a moved tree on return', async () => {
  const { active, details, workspace, moved } = createWorkspace()
  await flushPromises()
  const moving = details.pick('change', '/new')
  active.value = 'second'
  await flushPromises()
  workspace.expand('/two/src')
  moved.resolve(undefined)
  await moving
  await flushPromises()
  expect(files.roots).toHaveBeenCalledTimes(2)
  expect(workspace.vs.value.expanded).toEqual(['/two', '/two/src'])
  active.value = 'first'
  await flushPromises()
  expect(workspace.vs.value.expanded).toEqual(['/new'])
})

it('checks for a restored folder even if its path is unchanged after reopening', async () => {
  files.roots.mockResolvedValueOnce([{ path: '/one', name: 'one', gitRoot: '', missing: true }])
  const { details, workspace, moved } = createWorkspace()
  await flushPromises()
  expect(workspace.roots.value[0]?.missing).toBe(true)
  const moving = details.pick('change', '/one')
  moved.resolve(undefined)
  await moving
  await flushPromises()
  expect(files.roots).toHaveBeenCalledTimes(2)
  expect(workspace.roots.value[0]?.path).toBe('/one')
  expect(workspace.roots.value[0]?.missing).toBeFalsy()
})

it('shares a directory listing between expansion, reveal and refresh until it settles', async () => {
  const { workspace } = createWorkspace()
  await flushPromises()
  const delayed = Promise.withResolvers<{ entries: [] }>()
  files.list.mockReturnValueOnce(delayed.promise)
  workspace.expand('/one/src')
  const reveal = workspace.reveal('/one/src/main.ts')
  const refresh = workspace.refresh()
  await flushPromises()
  delayed.resolve({ entries: [] })
  await Promise.all([reveal, refresh])
  expect(files.list.mock.calls.map(([, path]) => path)).toEqual(['/one', '/one/src', '/one'])
  await workspace.refresh()
  expect(files.list.mock.calls.at(-1)?.[1]).toBe('/one/src')
})

it('retires old listings when ignored files become visible without unlocking newer reads', async () => {
  const old = Promise.withResolvers<never>()
  const current = Promise.withResolvers<{ entries: [] }>()
  files.list.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
  const { workspace } = createWorkspace()
  await flushPromises()
  workspace.settings.value.showIgnored = true
  await flushPromises()
  old.reject(new Error('obsolete'))
  await flushPromises()
  const reveal = workspace.reveal('/one/main.ts')
  current.resolve({ entries: [] })
  await reveal
  expect(files.list.mock.calls.map(([, , options]) => options.showIgnored)).toEqual([false, true])
  expect(workspace.rootsError.value).toBeUndefined()
  expect(workspace.vs.value.expanded).toEqual(['/one'])
})

it('shares an active read across preview pinning, reselection and automatic tab fallback', async () => {
  const { workspace } = createWorkspace()
  await flushPromises()
  const first = '/one/first.ts'
  const second = '/one/second.ts'
  const pending = Promise.withResolvers<{ text: string, etag: string }>()
  files.read.mockReturnValueOnce(pending.promise).mockResolvedValue({ notModified: true })
  workspace.openFile(first)
  workspace.openFile(first, true)
  workspace.openFile(second)
  workspace.selectTab(first)
  workspace.selectTab(second)
  workspace.closeTab(second)
  expect(workspace.vs.value.tabs).toEqual([{ path: first, pinned: true }])
  expect(workspace.vs.value.selected).toBe(first)
  expect(files.read.mock.calls.map(([, path]) => path)).toEqual([first, second])

  pending.resolve({ text: 'initial', etag: 'v1' })
  await flushPromises()
  workspace.selectTab(first)
  await flushPromises()
  expect(files.read).toHaveBeenLastCalledWith('first', first, { ifNoneMatch: 'v1' })
  expect(workspace.selectedContent.value?.text).toBe('initial')
})

it('still allows a forced refresh to supersede a pending preview', async () => {
  const { workspace } = createWorkspace()
  await flushPromises()
  const pending = Promise.withResolvers<{ text: string }>()
  files.read.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ text: 'new' })
  workspace.openFile('/one/file.ts')
  await workspace.refresh()
  pending.resolve({ text: 'old' })
  await flushPromises()
  expect(workspace.selectedContent.value?.text).toBe('new')
})

it('retires an evicted preview even when the same path reopens before its first response', async () => {
  const { workspace } = createWorkspace()
  await flushPromises()
  const old = Promise.withResolvers<{ text: string, etag: string }>()
  files.read.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ text: 'other' }).mockResolvedValueOnce({ text: 'current' })
  workspace.openFile('/one/file.md')
  workspace.openFile('/one/other.ts')
  workspace.openFile('/one/file.md')
  await flushPromises()
  old.resolve({ text: 'stale', etag: 'old' })
  await flushPromises()
  expect(workspace.selectedContent.value?.text).toBe('current')
  expect(workspace.vs.value.tabs).toEqual([{ path: '/one/file.md', pinned: false }])
})

it('drops the replaced preview cache without dropping a pinned file', async () => {
  const { workspace } = createWorkspace()
  await flushPromises()
  const pinned = '/one/pinned.md'
  const preview = '/one/preview.svg'
  files.read.mockResolvedValue({ text: 'cached', etag: 'v1' })
  workspace.openFile(pinned, true)
  workspace.openFile(preview)
  await flushPromises()
  workspace.openFile('/one/other.ts')
  workspace.openFile(preview)
  expect(files.read).toHaveBeenLastCalledWith('first', preview, { ifNoneMatch: undefined })
  workspace.selectTab(pinned)
  expect(files.read).toHaveBeenLastCalledWith('first', pinned, { ifNoneMatch: 'v1' })
})

it('pins a background preview without selecting it or issuing a second read', async () => {
  const { workspace } = createWorkspace()
  await flushPromises()
  const preview = '/one/preview.md'
  const selected = '/one/selected.ts'
  files.read.mockResolvedValue({ binary: false, text: 'hello' })
  workspace.openFile(preview)
  workspace.source.value = true
  workspace.openFile(selected, true)
  await flushPromises()
  workspace.pinTab(preview)
  expect(workspace.vs.value.selected).toBe(selected)
  expect(workspace.source.value).toBe(false)
  expect(workspace.canToggleSource.value).toBe(false)
  expect(files.read).toHaveBeenCalledTimes(2)
  workspace.openFile('/one/next.ts')
  expect(workspace.vs.value.tabs).toHaveLength(3)
  workspace.selectTab(preview)
  expect(workspace.canToggleSource.value).toBe(true)
  expect(workspace.source.value).toBe(true)
})

it('keeps file settings open across tree and tab size changes', async () => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useTemplateRef', useTemplateRef)
  vi.stubGlobal('usePanes', () => ({}))
  vi.stubGlobal('useShow', () => ({ target: ref() }))
  files.roots.mockResolvedValue([])
  const wrapper = mount(FilesPane, {
    props: { session: createSessionState('one') },
    global: {
      components: { UiPanel, UiMenuItem },
      mocks: { tt },
      stubs: {
        UiTabs: true, UiIcon: true, UiKeys: true, UiButton: true, UiEmpty: true,
        FilesFileTree: true, FilesFileViewer: true, EnvironmentDirectoryPicker: true,
        UiIconButton: { props: ['label'], template: '<button :aria-label="label" />' },
        UPopover: {
          props: ['open'],
          template: `<div><div @click="$emit('update:open', !open)"><slot /></div><slot v-if="open" name="content" /></div>`
        }
      }
    }
  })
  const tree = wrapper.get('[aria-label="Toggle file tree"]')
  await wrapper.get('[aria-label="Files settings"]').trigger('click')
  const menu = wrapper.get('[role=menu]')
  await menu.get('[role=menuitemcheckbox]').trigger('click')
  expect(tree.attributes('aria-pressed')).toBe('false')
  await menu.findAll('[role=menuitemradio]')[0]!.trigger('click')
  expect(wrapper.get('[role=menuitemradio][aria-checked=true]').text()).toBe('2')
  expect(menu.get('[role=menuitemcheckbox]').attributes('aria-checked')).toBe('false')
  await wrapper.get('button[aria-label="Files settings"]').trigger('click')
  expect(wrapper.find('[role=menu]').exists()).toBe(false)
  await tree.trigger('click')
  expect(tree.attributes('aria-pressed')).toBe('true')
})

it('keeps a replacement read pending when an earlier read of the same path fails', async () => {
  const { workspace } = createWorkspace()
  await flushPromises()
  const path = '/one/file.md'
  const old = Promise.withResolvers<never>()
  const latest = Promise.withResolvers<{ text: string, etag: string }>()
  files.read.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise)
  workspace.openFile(path)
  const refresh = workspace.refresh()
  old.reject(new Error('obsolete'))
  await flushPromises()
  expect(workspace.readErrors.value[path]).toBeUndefined()
  expect(workspace.reading.value[path]).toBe(true)
  workspace.selectTab(path)
  expect(files.read).toHaveBeenCalledTimes(2)
  latest.resolve({ text: 'current', etag: 'v2' })
  await refresh
  expect(workspace.reading.value[path]).toBeUndefined()
  expect(workspace.selectedContent.value?.text).toBe('current')
})

it('restarts directory listings independently of the selected file when toggling ignored files', async () => {
  const { workspace } = createWorkspace()
  await flushPromises()
  const path = '/one/doc.md'
  const pending = Promise.withResolvers<{ text: string }>()
  files.read.mockReturnValueOnce(pending.promise)
  workspace.openFile(path)
  workspace.settings.value.showIgnored = true
  await flushPromises()
  expect(files.list).toHaveBeenCalledTimes(2)
  expect(workspace.reading.value[path]).toBe(true)
  pending.resolve({ text: 'current' })
  await flushPromises()
  expect(workspace.selectedContent.value?.text).toBe('current')
  expect(files.read).toHaveBeenCalledOnce()
})

it('retains tab names without stale contents when a new folder denies access', async () => {
  const { current, workspace } = createWorkspace()
  const path = '/one/file.ts'
  await flushPromises()
  files.read.mockResolvedValueOnce({ text: 'Old', etag: 'v1' })
  workspace.openFile(path, true)
  await flushPromises()
  expect(workspace.selectedContent.value?.text).toBe('Old')
  files.read.mockRejectedValueOnce(new Error('[permission_denied] File unavailable'))
  current.value.meta.cwd = '/two'
  await flushPromises()
  expect(workspace.vs.value.tabs).toEqual([{ path, pinned: true }])
  expect(workspace.selectedContent.value).toBeNull()
  expect(workspace.readErrors.value[path]).toBe('File unavailable')
})

// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useFileWorkspace } from '~/composables/files/useFileWorkspace'
import { useWorkingFolder } from '~/composables/session/useWorkingFolder'
import type { FileRoot } from '~/lib/files/types'
import { createSessionState } from '~/lib/session/reducer'

const files = { roots: vi.fn(), list: vi.fn() }
const environment = { changeFolder: vi.fn() }
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => ({ version: 1 }) }))
vi.mock('~/stores/files.store', () => ({ useFilesStore: () => files }))
vi.mock('~/stores/environment.store', () => ({ useEnvironmentStore: () => environment }))
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => false }))

enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.stubGlobal('useState', (_: string, init: () => unknown) => ref(init()))
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  files.list.mockResolvedValue({ entries: [] })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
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

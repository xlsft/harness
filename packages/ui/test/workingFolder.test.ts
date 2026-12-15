import { effectScope, reactive } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useWorkingFolder } from '~/composables/useWorkingFolder'

const environment = { changeFolder: vi.fn(), addDirectory: vi.fn() }
const connection = reactive({ version: 1 })
const desktop = vi.fn()
const picker = vi.fn()
const toast = vi.fn()
vi.mock('~/stores/environment.store', () => ({ useEnvironmentStore: () => environment }))
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => desktop(), pickFolder: (cwd: string) => picker(cwd) }))

let scope: ReturnType<typeof effectScope>

beforeEach(() => {
  scope = effectScope()
  connection.version = 1
  desktop.mockReturnValue(true)
  vi.stubGlobal('tt', (label: string) => label)
  vi.stubGlobal('useToast', () => ({ add: toast }))
})

afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

function createFolder() {
  const meta = reactive({ id: 'one', cwd: '/first', remote: false })
  const refresh = vi.fn()
  const folder = scope.run(() => useWorkingFolder(() => meta, refresh))!
  return { meta, refresh, ...folder }
}

it.each(['switch', 'reconnect', 'move', 'remote', 'dispose'])('ignores a late native selection after %s', async (reason) => {
  const { meta, pick, pending } = createFolder()
  const dialog = Promise.withResolvers<string>()
  picker.mockReturnValueOnce(dialog.promise)
  const choosing = pick('change')
  expect(picker).toHaveBeenCalledWith('/first')
  expect(pending.value).toBe(true)
  if (reason === 'switch') {
    meta.id = 'two'
    meta.id = 'one'
  }
  if (reason === 'reconnect') connection.version++
  if (reason === 'move') meta.cwd = '/other'
  if (reason === 'remote') meta.remote = true
  if (reason === 'dispose') scope.stop()
  dialog.resolve('/old')
  await choosing
  expect(environment.changeFolder).not.toHaveBeenCalled()
  expect(pending.value).toBe(false)
})

it('does not reset the active tree when a move finishes after switching sessions', async () => {
  const { meta, pick, refresh } = createFolder()
  const move = Promise.withResolvers<undefined>()
  environment.changeFolder.mockReturnValueOnce(move.promise)
  const moving = pick('change', '/selected')
  expect(environment.changeFolder).toHaveBeenCalledWith('one', '/selected')
  meta.id = 'two'
  move.resolve(undefined)
  await moving
  expect(refresh).not.toHaveBeenCalled()
})

it('refreshes the tree once when moving reopens the same session', async () => {
  const { meta, pick, refresh } = createFolder()
  picker.mockResolvedValueOnce('/selected')
  environment.changeFolder.mockImplementationOnce(() => {
    meta.cwd = '/selected'
  })
  await Promise.all([pick('change'), pick('add')])
  expect(picker).toHaveBeenCalledOnce()
  expect(environment.changeFolder).toHaveBeenCalledWith('one', '/selected')
  expect(refresh).toHaveBeenCalledOnce()
})

it('uses the active web action only once and ignores cancelled selections', async () => {
  desktop.mockReturnValue(false)
  const { pick, browsing, choose, refresh } = createFolder()
  await pick('change')
  expect(browsing.value).toBe(true)
  browsing.value = false
  await choose('/cancelled')
  expect(environment.changeFolder).not.toHaveBeenCalled()
  await pick('add')
  await Promise.all([choose('/extra'), choose('/duplicate')])
  expect(environment.addDirectory).toHaveBeenCalledExactlyOnceWith('one', '/extra')
  expect(browsing.value).toBe(false)
  expect(refresh).not.toHaveBeenCalled()
  expect(toast).toHaveBeenCalledOnce()
})

it('releases the pending state on native cancellation or failure', async () => {
  const { pick, pending } = createFolder()
  picker.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('Dialog unavailable'))
  await pick('change')
  expect(pending.value).toBe(false)
  expect(toast).not.toHaveBeenCalled()
  await pick('change')
  expect(pending.value).toBe(false)
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Could not change the folder', color: 'error' }))
})

import { effectScope, reactive } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SessionMeta } from '~/lib/session/types'
import { useWorkingFolder } from '~/composables/session/useWorkingFolder'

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
  const meta = reactive({ id: 'one', cwd: '/first', remote: false, status: 'idle' as SessionMeta['status'] })
  const folder = scope.run(() => useWorkingFolder(() => meta))!
  return { meta, ...folder }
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

it('keeps a newer selection active when an older move finishes after switching sessions', async () => {
  const { meta, pick, pending } = createFolder()
  const move = Promise.withResolvers<undefined>()
  environment.changeFolder.mockReturnValueOnce(move.promise)
  const moving = pick('change', '/selected')
  expect(environment.changeFolder).toHaveBeenCalledWith('one', '/selected')
  meta.id = 'two'
  desktop.mockReturnValue(false)
  await pick('add')
  move.resolve(undefined)
  await moving
  expect(pending.value).toBe(true)
})

it('only moves once when selecting a folder reopens the same session', async () => {
  const { meta, pick, pending } = createFolder()
  picker.mockResolvedValueOnce('/selected')
  environment.changeFolder.mockImplementationOnce(() => {
    meta.cwd = '/selected'
  })
  await Promise.all([pick('change'), pick('add')])
  expect(picker).toHaveBeenCalledOnce()
  expect(environment.changeFolder).toHaveBeenCalledWith('one', '/selected')
  expect(environment.changeFolder).toHaveBeenCalledOnce()
  expect(pending.value).toBe(false)
})

it('uses the active web action only once and ignores cancelled selections', async () => {
  desktop.mockReturnValue(false)
  const { pick, browsing, choose, pending } = createFolder()
  await pick('change')
  expect(browsing.value).toBe(true)
  browsing.value = false
  await choose('/cancelled')
  expect(environment.changeFolder).not.toHaveBeenCalled()
  await pick('add')
  await Promise.all([choose('/extra'), choose('/duplicate')])
  expect(environment.addDirectory).toHaveBeenCalledExactlyOnceWith('one', '/extra')
  expect(browsing.value).toBe(false)
  expect(pending.value).toBe(false)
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

it('prevents folder changes during a turn even if the picker opened before it began', async () => {
  const { meta, pick, changeDisabled } = createFolder()
  const dialog = Promise.withResolvers<string>()
  picker.mockReturnValueOnce(dialog.promise)
  const choosing = pick('change')
  meta.status = 'working'
  expect(changeDisabled.value).toBe(true)
  await pick('change', '/second')
  dialog.resolve('/stale')
  await choosing
  expect(environment.changeFolder).not.toHaveBeenCalled()
  meta.status = 'idle'
  await pick('change', '/second')
  expect(environment.changeFolder).toHaveBeenCalledExactlyOnceWith('one', '/second')
})

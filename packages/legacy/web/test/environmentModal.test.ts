// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Modal from '~/components/environment/Modal.vue'
import { EnvironmentParseError, type EnvironmentView } from '~/lib/environment/types'
import { createSessionState } from '~/lib/session/reducer'
import { tt } from '~~/modules/locales/runtime'

const environment = { load: vi.fn(), update: vi.fn(), listBranches: vi.fn() }
const connection = reactive({ version: 1 })
const desktop = vi.fn()
const picker = vi.fn()
const toast = vi.fn()
vi.mock('~/stores/environment.store', () => ({ useEnvironmentStore: () => environment }))
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => desktop(), pickFolder: (path: string) => picker(path) }))

const view: EnvironmentView = {
  folder: '/repo', name: '', worktree: false, baseRef: '', additionalFolders: [],
  env: 'A=1', exists: true, readOnly: false, updatedAt: '', variableNames: ['A']
}

enableAutoUnmount(afterEach)
beforeEach(() => {
  connection.version = 1
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useToast', () => ({ add: toast }))
  environment.load.mockResolvedValue(view)
  environment.listBranches.mockResolvedValue({ current: 'main', branches: [{ name: 'main' }, { name: 'dev' }] })
  environment.update.mockResolvedValue({ environment: view, appliedSessionIds: ['a'] })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

async function setup() {
  const wrapper = mount(Modal, {
    props: { session: createSessionState('a', { cwd: view.folder }), open: true },
    global: {
      mocks: { tt },
      stubs: {
        UiModal: { template: '<div><slot /></div>' },
        UiButton: { template: '<button><slot /></button>' },
        UiIconButton: { props: ['label'], template: '<button>{{ label }}</button>' },
        UiIcon: true, UiLoader: true,
        UiToggle: { props: ['modelValue'], template: '<input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)">' },
        UiSelect: { name: 'BranchSelect', props: ['options', 'modelValue'], template: '<span>{{ options.map(o => o.label).join(",") }}</span>' },
        EnvironmentDirectoryPicker: { name: 'DirectoryPicker', props: ['open', 'start'], template: '<div />' }
      }
    }
  })
  await flushPromises()
  const click = (label: string) => wrapper.findAll('button').find(button => button.text().startsWith(label))!.trigger('click')
  return { wrapper, click }
}

it('retires old loads and hides the previous editable form when a reload fails', async () => {
  const pending = Promise.withResolvers<EnvironmentView>()
  environment.load.mockReturnValueOnce(pending.promise)
  const { wrapper } = await setup()
  await wrapper.setProps({ session: createSessionState('b') })
  await flushPromises()
  pending.resolve({ ...view, name: 'stale' })
  await flushPromises()
  expect((wrapper.get('input').element as HTMLInputElement).value).toBe('repo')
  expect(environment.load).toHaveBeenLastCalledWith('b')
  environment.load.mockRejectedValueOnce(new Error('[unavailable] Try again'))
  connection.version++
  await flushPromises()
  expect(wrapper.text()).toContain('Try again')
  expect(wrapper.find('input').exists()).toBe(false)
  expect(wrapper.text()).not.toContain('Save')
})

it('isolates native choices and branch responses across openings at the same path', async () => {
  desktop.mockReturnValue(true)
  const selected = Promise.withResolvers<string>()
  const branches = Promise.withResolvers<{ current: string, branches: never[] }>()
  picker.mockReturnValueOnce(selected.promise)
  environment.listBranches.mockReturnValueOnce(branches.promise)
  const { wrapper, click } = await setup()
  await click('Add')
  expect(picker).toHaveBeenCalledWith('/repo')
  await wrapper.setProps({ open: false })
  await wrapper.setProps({ open: true })
  await flushPromises()
  selected.resolve('/stale')
  branches.resolve({ current: 'stale', branches: [] })
  await flushPromises()
  expect(wrapper.text()).toContain('main,dev')
  expect(wrapper.text()).not.toContain('stale')
  expect(environment.listBranches).toHaveBeenCalledTimes(2)
})

it('distinguishes saved branch pins from following the current branch even when discovery omits them', async () => {
  environment.load.mockResolvedValueOnce({
    ...view, baseRef: 'main',
    additionalFolders: [{ path: '/extra', baseRef: 'release', worktree: true, exists: true, gitBranch: '' }]
  })
  const { wrapper, click } = await setup()
  const selects = wrapper.findAllComponents({ name: 'BranchSelect' })
  expect(selects).toHaveLength(2)
  for (const [index, branch] of ['main', 'release'].entries()) {
    const select = selects[index]!
    expect(select.props('modelValue')).toBe(branch)
    expect(select.props('options')).toEqual(expect.arrayContaining([
      { value: '', label: 'main', hint: 'default' },
      { value: branch, label: branch }
    ]))
  }
  await click('Save')
  expect(environment.update.mock.calls[0]![0]).toMatchObject({
    baseRef: 'main', additionalFolders: [{ path: '/extra', baseRef: 'release' }]
  })
})

it('submits detached fields and browser choices once without branch or existence metadata', async () => {
  const pending = Promise.withResolvers<{ appliedSessionIds: string[] }>()
  environment.update.mockReturnValueOnce(pending.promise)
  const { wrapper, click } = await setup()
  await click('Add')
  const browser = wrapper.getComponent({ name: 'DirectoryPicker' })
  expect(browser.props()).toMatchObject({ open: true, start: '/repo' })
  browser.vm.$emit('pick', '/extra')
  browser.vm.$emit('pick', '/extra')
  await wrapper.get('input').setValue('  project  ')
  await wrapper.get('[type="checkbox"]').setValue(true)
  await click('Save')
  await click('Saving')
  expect(environment.update).toHaveBeenCalledExactlyOnceWith({
    folder: '/repo', name: 'project', worktree: true, baseRef: '', env: 'A=1',
    additionalFolders: [{ path: '/extra', worktree: false, baseRef: '' }]
  }, { sessionId: 'a' })
  expect(view.worktree).toBe(false)
  expect(view.additionalFolders).toEqual([])
  await wrapper.get('input').setValue('next')
  pending.resolve({ appliedSessionIds: ['a'] })
  await flushPromises()
  expect(wrapper.emitted('update:open')).toBeUndefined()
  expect(toast).not.toHaveBeenCalled()
  await click('Save')
  await flushPromises()
  expect(toast).toHaveBeenCalledOnce()
  expect(wrapper.emitted('update:open')).toEqual([[false]])
})

it('allows a fresh save after reconnect and ignores the old response', async () => {
  const pending = Promise.withResolvers<{ appliedSessionIds: string[] }>()
  environment.update.mockReturnValueOnce(pending.promise)
  const { wrapper, click } = await setup()
  await click('Save')
  connection.version++
  await flushPromises()
  pending.resolve({ appliedSessionIds: ['a'] })
  await flushPromises()
  expect(wrapper.emitted('update:open')).toBeUndefined()
  expect(toast).not.toHaveBeenCalled()
  await click('Save')
  expect(environment.update).toHaveBeenCalledTimes(2)
})

it('keeps dotenv errors scoped to the rejected text and validates edits before saving', async () => {
  environment.update.mockRejectedValueOnce(new EnvironmentParseError([{ line: 1, message: 'Rejected' }]))
  const { wrapper, click } = await setup()
  await click('Save')
  await flushPromises()
  expect(wrapper.text()).toContain('Rejected')
  await wrapper.get('textarea').setValue('1INVALID=value')
  expect(wrapper.text()).not.toContain('Rejected')
  await click('Done')
  await click('Save')
  expect(environment.update).toHaveBeenCalledOnce()
  expect(wrapper.find('textarea').exists()).toBe(true)
  await wrapper.get('textarea').setValue('B=2')
  await click('Done')
  await click('Save')
  expect(environment.update).toHaveBeenLastCalledWith(expect.objectContaining({ env: 'B=2' }), { sessionId: 'a' })
})

it('never queries local branches or offers saving for a read-only remote environment', async () => {
  environment.load.mockResolvedValueOnce({ ...view, readOnly: true, folder: '' })
  const { wrapper } = await setup()
  expect(environment.listBranches).not.toHaveBeenCalled()
  expect(wrapper.text()).not.toContain('Save')
  expect(wrapper.find('input').exists()).toBe(false)
})

it('discards branch choices for a removed row even when the folder is added back', async () => {
  const { wrapper, click } = await setup()
  const pending = Promise.withResolvers<{ current: string, branches: never[] }>()
  environment.listBranches.mockReturnValueOnce(pending.promise)
  desktop.mockReturnValue(true)
  picker.mockResolvedValue('/extra')
  await click('Add')
  await flushPromises()
  await click('Remove extra')
  await click('Add')
  await flushPromises()
  pending.resolve({ current: 'stale', branches: [] })
  await flushPromises()
  expect(wrapper.text()).not.toContain('stale')
  expect(environment.listBranches).toHaveBeenCalledTimes(3)
})

it('waits for a connection and keeps a newer dotenv edit when submission fails', async () => {
  connection.version = 0
  const pending = Promise.withResolvers<never>()
  environment.update.mockReturnValueOnce(pending.promise)
  const { wrapper, click } = await setup()
  expect(environment.load).not.toHaveBeenCalled()
  connection.version++
  await flushPromises()
  await click('Save')
  await click('Environment variables')
  await wrapper.get('textarea').setValue('NEXT=2')
  pending.reject(new EnvironmentParseError([{ line: 1, message: 'stale' }]))
  await flushPromises()
  expect(wrapper.text()).not.toContain('stale')
  expect(wrapper.get('textarea').element.value).toBe('NEXT=2')
})

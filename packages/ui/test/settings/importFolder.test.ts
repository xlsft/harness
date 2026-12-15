// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SettingsImportHeader from '~/components/settings/import/Header.vue'
import SettingsImportFolder from '~/components/settings/import/Folder.vue'
import SettingsImportProject from '~/components/settings/import/Project.vue'
import UiSettingsToggle from '~~/modules/ui/components/layout/settings-toggle/SettingsToggle.vue'
import UiInput from '../../modules/ui/components/form/input/Input.vue'
import { tt } from '~~/modules/locales/runtime'

const recent = vi.hoisted(() => vi.fn())
vi.mock('~/stores/environment.store', () => ({ useEnvironmentStore: () => ({ listRecentFolders: recent }) }))

const picker = vi.hoisted(() => vi.fn())
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => true, pickFolder: picker }))

const imports = { scanProject: vi.fn(), runProject: vi.fn() }
const global = {
  components: { SettingsImportHeader, SettingsImportFolder, UiInput, UiSettingsToggle },
  mocks: { tt },
  stubs: {
    UiButton: { template: '<button><slot /></button>' },
    UiIconButton: true, UiIcon: true
  }
}

enableAutoUnmount(afterEach)
beforeEach(() => {
  for (const [name, value] of Object.entries({ ref, computed, onMounted, watch, tt })) vi.stubGlobal(name, value)
  recent.mockResolvedValue([{ name: 'Recent', path: '/recent' }])
  vi.stubGlobal('useImportsStore', () => imports)
  imports.scanProject.mockImplementation(async (root: string) => ({ root, items: [] }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('passes the chosen folder directly to the scanner before the model round trip', async () => {
  const wrapper = mount(SettingsImportProject, { global })
  await flushPromises()
  await wrapper.findAll('button').find(b => b.text() === 'Recent')!.trigger('click')
  await flushPromises()
  expect(imports.scanProject).toHaveBeenCalledExactlyOnceWith('/recent')
  expect(wrapper.text()).toContain('/recent')
  picker.mockResolvedValueOnce('/selected')
  await wrapper.findAll('button').find(b => b.text() === tt('Choose…'))!.trigger('click')
  await flushPromises()
  expect(picker).toHaveBeenCalledWith('/recent')
  expect(imports.scanProject).toHaveBeenLastCalledWith('/selected')
  await wrapper.get('input').setValue('  /typed  ')
  await wrapper.get('form').trigger('submit')
  expect(imports.scanProject).toHaveBeenLastCalledWith('/typed')
})

const connection = reactive({ version: 1 })
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))

it('accepts suggestions only from the current connection', async () => {
  const pending = Promise.withResolvers<{ name: string, path: string }[]>()
  recent.mockReturnValueOnce(pending.promise)
  const wrapper = mount(SettingsImportFolder, { global, props: { showRecent: true } })
  connection.version++
  await flushPromises()
  pending.resolve([{ name: 'Old', path: '/old' }])
  await flushPromises()
  expect(wrapper.text()).not.toContain('Old')
  await wrapper.findAll('button').find(b => b.text() === 'Recent')!.trigger('click')
  expect(wrapper.emitted('look')).toEqual([['/recent']])
})

it('keeps manual input available when folder history is unsupported', async () => {
  recent.mockRejectedValueOnce(new Error('Unsupported'))
  const wrapper = mount(SettingsImportProject, { global })
  await flushPromises()
  await wrapper.get('input').setValue('/typed')
  await wrapper.get('form').trigger('submit')
  expect(imports.scanProject).toHaveBeenCalledExactlyOnceWith('/typed')
})

it('discards an old preview even after typing the original folder again', async () => {
  const pending = Promise.withResolvers<{ root: string, items: never[] }>()
  imports.scanProject.mockReturnValueOnce(pending.promise)
  const wrapper = mount(SettingsImportProject, { global })
  const input = wrapper.get('input')
  await input.setValue('/old')
  await wrapper.get('form').trigger('submit')
  await input.setValue('/other')
  await input.setValue('/old')
  pending.resolve({ root: '/old', items: [] })
  await flushPromises()
  expect(wrapper.text()).not.toContain('/old')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(wrapper.text()).toContain('/old')
  connection.version++
  await flushPromises()
  expect(wrapper.text()).not.toContain('/old')
})

it.each([false, true])('never rescans an edited path after importing with force=%s', async (force) => {
  const pending = Promise.withResolvers<object>()
  imports.runProject.mockReturnValueOnce(pending.promise)
  imports.scanProject.mockResolvedValueOnce({ root: '/a', items: [{ source: '/a/CLAUDE.md', status: 'new' }] })
  const wrapper = mount(SettingsImportProject, { global })
  await wrapper.get('input').setValue('/a')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  const replace = wrapper.get('[role="switch"][aria-label="Replace what differs"]')
  expect(replace.attributes('aria-checked')).toBe('false')
  if (force) await replace.trigger('click')
  await wrapper.findAll('button').findLast(b => b.text() === tt('Import'))!.trigger('click')
  expect(imports.runProject).toHaveBeenCalledWith('/a', force)
  await wrapper.get('input').setValue('/b')
  expect(wrapper.text()).not.toContain('/a/CLAUDE.md')
  pending.resolve({ items: [] })
  await flushPromises()
  expect(imports.scanProject).toHaveBeenCalledExactlyOnceWith('/a')
})

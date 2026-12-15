// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SettingsImportFolder from '~/components/settings/import/Folder.vue'
import SettingsImportProject from '~/components/settings/import/Project.vue'
import UiInput from '../../modules/ui/components/form/input/Input.vue'
import { tt } from '~~/modules/locales/runtime'

const picker = vi.hoisted(() => vi.fn())
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => true, pickFolder: picker }))

const imports = { scanProject: vi.fn(), runProject: vi.fn() }
const global = {
  components: { SettingsImportFolder, UiInput },
  mocks: { tt },
  stubs: {
    UiButton: { template: '<button><slot /></button>' },
    UiIcon: true, UiToggle: true, UiSettingsRow: true
  }
}

enableAutoUnmount(afterEach)
beforeEach(() => {
  for (const [name, value] of Object.entries({ ref, computed, onMounted, watch, tt })) vi.stubGlobal(name, value)
  vi.stubGlobal('useDeviceStore', () => ({ listRecentFolders: async () => [{ name: 'Recent', path: '/recent' }] }))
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

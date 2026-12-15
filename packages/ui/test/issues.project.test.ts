// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, h, markRaw, ref, Suspense, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import ProjectForm from '~/components/issues/ProjectForm.vue'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

async function openProject(editing: boolean) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const client = markRaw(new MockTransport())
  useSessionStore().transport = client
  const api = client.issues()
  const project = (await api.listProjects())[0]!
  await api.setFolderLink('/work/core', project.id)
  const folders = vi.spyOn(api, 'listFolderLinks')
  const admin = vi.spyOn(client.users(), 'isAdmin').mockResolvedValue(true)
  const trackers = vi.spyOn(api, 'listConnections').mockRejectedValue(new Error('Trackers offline'))
  for (const [name, value] of Object.entries({ computed, ref, watch, tt })) vi.stubGlobal(name, value)
  const wrapper = mount({
    render: () => h(Suspense, null, { default: () => h(ProjectForm, editing ? { project } : {}) })
  }, {
    global: {
      plugins: [pinia],
      mocks: { tt },
      stubs: {
        IssuesEditor: { props: ['error'], template: '<div>{{ error }}<slot /></div>' },
        UiInput: { props: ['modelValue'], template: '<input :value="modelValue">' },
        UiButton: true, UiSelect: true, UiTextarea: true, UiToggle: true
      }
    }
  })
  await flushPromises()
  return { wrapper, folders, admin, trackers }
}

it('loads the linked folder without consulting trackers or creation permissions while editing', async () => {
  const { wrapper, folders, admin, trackers } = await openProject(true)
  expect(folders).toHaveBeenCalledOnce()
  expect(admin).not.toHaveBeenCalled()
  expect(trackers).not.toHaveBeenCalled()
  expect(wrapper.get<HTMLInputElement>('input[placeholder="/path/to/the/repository"]').element.value).toBe('/work/core')
  expect(wrapper.text()).toContain('Shared with')
})

it('keeps the global option and tracker error visible while creating a project', async () => {
  const { wrapper, folders, admin, trackers } = await openProject(false)
  expect(folders).not.toHaveBeenCalled()
  expect(admin).toHaveBeenCalledOnce()
  expect(trackers).toHaveBeenCalledOnce()
  expect(wrapper.text()).toContain('Global')
  expect(wrapper.text()).toContain('Trackers offline')
})

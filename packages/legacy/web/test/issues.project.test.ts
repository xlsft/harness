// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, h, markRaw, ref, Suspense, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useProjectFolders } from '~/composables/issues/useProjectFolders'
import IssuesSourceFolders from '~/components/issues/SourceFolders.vue'
import { ProjectLevel } from '~/lib/issues/types'
import ProjectForm from '~/components/issues/ProjectForm.vue'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/test/fixtures/transport'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

async function openProject(editing: boolean, seed?: string, level = ProjectLevel.MANAGE) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const client = markRaw(new MockTransport())
  useSessionStore().transport = client
  const api = client.issues()
  const project = (await api.listProjects())[0]!
  await api.setFolderLink('/work/core', project.id)
  await api.setFolderLink('/work/web', project.id)
  const folders = vi.spyOn(api, 'listFolderLinks')
  const admin = vi.spyOn(client.users(), 'isAdmin').mockResolvedValue(true)
  const trackers = vi.spyOn(api, 'listConnections').mockRejectedValue(new Error('Trackers offline'))
  for (const [name, value] of Object.entries({ computed, ref, watch, tt })) vi.stubGlobal(name, value)
  const wrapper = mount({
    render: () => h(Suspense, null, { default: () => h(ProjectForm, editing ? { project: { ...project, level } } : { compact: !!seed, seed }) })
  }, {
    global: {
      plugins: [pinia],
      components: { IssuesSourceFolders },
      mocks: { tt },
      stubs: {
        IssuesEditor: { props: ['error', 'save'], template: '<div>{{ error }}<slot /><button @click="save">Save</button></div>' },
        UiInput: { props: ['modelValue'], template: '<input :value="modelValue">' },
        UiIcon: true, UiIconButton: true, EnvironmentDirectoryPicker: true, UiButton: true, UiSelect: true, UiTextarea: true, UiToggle: true
      }
    }
  })
  await flushPromises()
  return { wrapper, folders, admin, trackers, api, project }
}

it('loads the linked folder without consulting trackers or creation permissions while editing', async () => {
  const { wrapper, folders, admin, trackers } = await openProject(true)
  expect(folders).toHaveBeenCalledOnce()
  expect(admin).not.toHaveBeenCalled()
  expect(trackers).not.toHaveBeenCalled()
  expect(wrapper.text()).toContain('/work/core')
  expect(wrapper.text()).toContain('/work/web')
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

it('updates only local folder links without management access', async () => {
  const { wrapper, api } = await openProject(true, undefined, ProjectLevel.VIEW)
  const update = vi.spyOn(api, 'updateProject')
  const share = vi.spyOn(api, 'setShares')
  const write = vi.spyOn(api, 'setFolderLink')
  wrapper.getComponent(IssuesSourceFolders).vm.$emit('update:modelValue', ['/work/core'])
  await wrapper.findAll('button').find(button => button.text() === 'Save')!.trigger('click')
  await flushPromises()
  expect(write).toHaveBeenCalledExactlyOnceWith('/work/web', '')
  expect(update).not.toHaveBeenCalled()
  expect(share).not.toHaveBeenCalled()
})

it('saves folder changes without taking over another project or touching unchanged links', async () => {
  const { api, project } = await openProject(true)
  const draft = useProjectFolders(['/work/core', '/work/web'])
  await api.setFolderLink('/other', 'another')
  draft.folders.value = ['/work/web', '/other']
  await expect(draft.prepare(project.id)).rejects.toThrow('/other')
  const write = vi.spyOn(api, 'setFolderLink')
  draft.folders.value = ['/work/web', '/work/app']
  const persist = await draft.prepare(project.id)
  await persist(project.id)
  expect(write.mock.calls).toEqual([['/work/app', project.id], ['/work/core', '']])
  await (await draft.prepare(project.id))(project.id)
  expect(write).toHaveBeenCalledTimes(2)
})

it('creates one personal project with the initial folder and another picked folder', async () => {
  const { api, wrapper } = await openProject(false, '/work/demo')
  wrapper.getComponent(IssuesSourceFolders).vm.$emit('update:modelValue', ['/work/demo', '/work/backend'])
  await wrapper.get('button').trigger('click')
  await flushPromises()
  const project = (await api.listProjects()).find(item => item.metadata?.name === 'demo')
  expect(project?.metadata?.ticker).toBe('DEMO')
  expect((await api.listFolderLinks()).filter(link => link.projectId === project?.id).map(link => link.folder)).toEqual(['/work/demo', '/work/backend'])
})

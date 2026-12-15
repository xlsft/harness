// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, h, markRaw, ref, Suspense, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Frame from '~/components/issues/Frame.vue'
import { BoardScope, ProjectScope } from '~/lib/issues/types'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function setup() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().transport = markRaw(new MockTransport())
  const api = useSessionStore().transport!.issues()
  const project = await api.createProject({ scope: ProjectScope.PERSONAL, metadata: { name: 'Second', ticker: 'NEXT' } })
  await api.saveView('Second view', { projectId: project.id, query: 'new', labels: ['bug'], sort: 'created' })
  for (const [key, value] of Object.entries({ computed, ref, watch, tt, useRoute: () => ({ query: {} }) })) vi.stubGlobal(key, value)
  const wrapper = mount({ render: () => h(Suspense, null, { default: () => h(Frame) }) }, {
    global: {
      plugins: [pinia],
      mocks: { tt },
      stubs: {
        PageShell: { template: '<div><slot /></div>' },
        UiTabs: { template: `<button @click="$emit('update:modelValue', 'list')">List</button>` },
        UiSelect: { template: `<button @click="$emit('update:modelValue', '${project.id}')" />` },
        UiInput: { template: `<input @input="$emit('update:modelValue', $event.target.value)">` },
        UiButton: true, UiToggle: true, UiEmpty: true, UiNotice: { template: '<div role="alert"><slot /></div>' },
        IssuesDetail: true, IssuesProjectForm: true, IssuesBoardForm: true
      }
    }
  })
  await flushPromises()
  const list = vi.spyOn(api, 'listCards')
  await wrapper.get('button').trigger('click')
  await vi.advanceTimersByTimeAsync(200)
  expect(list).toHaveBeenCalledOnce()
  list.mockClear()
  return { wrapper, api, project, list }
}

it('loads one issue list after project selection and debounces later filter edits', async () => {
  const { wrapper, list, project } = await setup()
  await wrapper.get('[aria-label="Project"]').trigger('click')
  await vi.advanceTimersByTimeAsync(200)
  expect(list).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ projectId: project.id }))
  list.mockClear()
  const input = wrapper.get('input[aria-label="Search issues"]')
  await input.setValue('old')
  await vi.advanceTimersByTimeAsync(100)
  await input.setValue('new')
  await vi.advanceTimersByTimeAsync(199)
  expect(list).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(list).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ projectId: project.id, query: 'new' }))
})

it('applies a saved view once even when its boards arrive after the debounce interval', async () => {
  const { wrapper, api, project, list } = await setup()
  const boards = Promise.withResolvers<Awaited<ReturnType<typeof api.listBoards>>>()
  vi.spyOn(api, 'listBoards').mockReturnValueOnce(boards.promise)
  await wrapper.findAll('button').find(button => button.text() === 'Second view')!.trigger('click')
  await vi.advanceTimersByTimeAsync(250)
  expect(list).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ projectId: project.id, query: 'new', labels: ['bug'], sort: 'created' }))
  boards.resolve([])
  await flushPromises()
  expect(list).toHaveBeenCalledOnce()
})

it('keeps a rejected list visible when board loading finishes and retries the same project', async () => {
  const { wrapper, api, list, project } = await setup()
  const boards = Promise.withResolvers<Awaited<ReturnType<typeof api.listBoards>>>()
  vi.spyOn(api, 'listBoards').mockReturnValueOnce(boards.promise)
  list.mockRejectedValueOnce(new Error('Try again'))
  await wrapper.get('[aria-label="Project"]').trigger('click')
  await flushPromises()
  boards.resolve([])
  await flushPromises()
  await wrapper.get('[role=alert] button').trigger('click')
  await vi.advanceTimersByTimeAsync(250)
  expect(list).toHaveBeenCalledTimes(2)
  expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: project.id }))
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
})

it('discards a late failure after a new filter has loaded', async () => {
  const { wrapper, list } = await setup()
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof list>>>()
  list.mockReturnValueOnce(delayed.promise)
  const input = wrapper.get('input[aria-label="Search issues"]')
  await input.setValue('old')
  await vi.advanceTimersByTimeAsync(200)
  await input.setValue('new')
  await vi.advanceTimersByTimeAsync(200)
  expect(list).toHaveBeenCalledTimes(2)
  delayed.reject(new Error('Old search failed'))
  await flushPromises()
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
})

it('never starts board reads from a previous workspace after reconnect', async () => {
  await setup()
  const session = useSessionStore()
  const pending = markRaw(new MockTransport())
  const api = pending.issues()
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof api.listProjects>>>()
  const request = vi.spyOn(api, 'listProjects').mockReturnValueOnce(delayed.promise)
  session.transport = pending
  await flushPromises()
  expect(request).toHaveBeenCalledOnce()
  const active = markRaw(new MockTransport())
  const boards = vi.spyOn(active.issues(), 'listBoards')
  session.transport = active
  await flushPromises()
  expect(boards).toHaveBeenCalledOnce()
  delayed.resolve([])
  await flushPromises()
  expect(boards).toHaveBeenCalledOnce()
})

it('does not continue loading a project after its workspace has unmounted', async () => {
  const { wrapper, api, project } = await setup()
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof api.listBoards>>>()
  const rows = [await api.createBoard({ projectId: project.id, scope: BoardScope.PERSONAL, name: 'New board' })]
  vi.spyOn(api, 'listBoards').mockReturnValueOnce(delayed.promise)
  const board = vi.spyOn(api, 'getBoard')
  await wrapper.get('[aria-label="Project"]').trigger('click')
  wrapper.unmount()
  delayed.resolve(rows)
  await flushPromises()
  expect(board).not.toHaveBeenCalled()
})

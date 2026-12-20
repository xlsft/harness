// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, h, markRaw, ref, Suspense, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Frame from '~/components/issues/Frame.vue'
import { BoardScope, CardPriority, ProjectScope } from '~/lib/issues/types'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/test/fixtures/transport'

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function setup(mode: 'list' | 'board' = 'list') {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const pinia = createPinia()
  setActivePinia(pinia)
  const client = markRaw(new MockTransport())
  useSessionStore().transport = client
  const api = client.issues()
  const project = await api.createProject({ scope: ProjectScope.PERSONAL, metadata: { name: 'Second', ticker: 'NEXT' } })
  await api.saveView('Second view', {
    projectId: project.id, query: 'new', labels: ['bug', 'design'], sort: 'created', assigneeIds: ['me', 'another'], priorities: [CardPriority.HIGH, CardPriority.URGENT], blocked: true
  })
  for (const [key, value] of Object.entries({ computed, ref, watch, tt, useRoute: () => ({ query: {} }) })) vi.stubGlobal(key, value)
  const wrapper = mount({ render: () => h(Suspense, null, { default: () => h(Frame) }) }, {
    global: {
      plugins: [pinia],
      mocks: { tt },
      stubs: {
        PageShell: { template: '<div><slot /></div>' },
        UiTabs: { template: `<button @click="$emit('update:modelValue', 'list')">List</button>` },
        UiSelect: { template: `<button @click="$emit('update:modelValue', '${project.id}')" />` },
        UiInput: { props: ['modelValue'], template: `<input :value="modelValue" @input="$emit('update:modelValue', $event.target.value)">` },
        UiButton: { template: '<button><slot /></button>' }, UiToggle: { template: `<button type="button" @click="$emit('update:modelValue', true)">Share board</button>` }, UiEmpty: true, UiNotice: { template: '<div role="alert"><slot /></div>' },
        AppExternalLink: true, IssuesProjectForm: true, IssuesBoardForm: true,
        IssuesDetail: { template: `<button aria-label="Update issue" @click="$emit('changed')" />` }
      }
    }
  })
  await flushPromises()
  const list = vi.spyOn(api, 'listCards')
  if (mode === 'board') return { wrapper, api, project, list }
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

it('consumes a pending search when a card change refreshes the list immediately', async () => {
  const { wrapper, list } = await setup()
  await wrapper.findAll('button').find(button => button.text().includes('DEMO-7'))!.trigger('click')
  const input = wrapper.get('input[aria-label="Search issues"]')
  await input.setValue('signing')
  await vi.advanceTimersByTimeAsync(100)
  await wrapper.get('[aria-label="Update issue"]').trigger('click')
  expect(list).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ query: 'signing' }))
  await vi.advanceTimersByTimeAsync(200)
  expect(list).toHaveBeenCalledOnce()
  await input.setValue('next')
  await vi.advanceTimersByTimeAsync(200)
  expect(list).toHaveBeenCalledTimes(2)
  expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ query: 'next' }))
})

it('cancels a pending search on unmount', async () => {
  const { wrapper, list } = await setup()
  await wrapper.get('input[aria-label="Search issues"]').setValue('pending')
  wrapper.unmount()
  await vi.advanceTimersByTimeAsync(200)
  expect(list).not.toHaveBeenCalled()
})

it('applies a saved view once even when its boards arrive after the debounce interval', async () => {
  const { wrapper, api, project, list } = await setup()
  const boards = Promise.withResolvers<Awaited<ReturnType<typeof api.listBoards>>>()
  vi.spyOn(api, 'listBoards').mockReturnValueOnce(boards.promise)
  await wrapper.findAll('button').find(button => button.text() === 'Second view')!.trigger('click')
  await vi.advanceTimersByTimeAsync(250)
  expect(list).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ projectId: project.id, query: 'new', labels: ['bug', 'design'], sort: 'created' }))
  boards.resolve([])
  await flushPromises()
  expect(list).toHaveBeenCalledOnce()
})

it('saves the same filter that the list reads after applying and editing a view', async () => {
  const { wrapper, api, project, list } = await setup()
  const save = vi.spyOn(api, 'saveView')
  await wrapper.findAll('button').find(button => button.text() === 'Second view')!.trigger('click')
  list.mockClear()
  await wrapper.get('input[aria-label="Label"]').setValue(' ui ')
  await wrapper.get('input[aria-label="Name of the view"]').setValue('UI issues')
  await wrapper.get('form').trigger('submit')
  await vi.advanceTimersByTimeAsync(200)
  const filter = {
    projectId: project.id, query: 'new', labels: ['ui', 'design'], sort: 'created', assigneeIds: ['me', 'another'], priorities: [CardPriority.HIGH, CardPriority.URGENT], blocked: true
  }
  expect(save).toHaveBeenCalledExactlyOnceWith('UI issues', filter)
  expect(list).toHaveBeenCalledExactlyOnceWith(filter)
  await wrapper.get('[aria-label="Remove design"]').trigger('click')
  await wrapper.get('[aria-label="Remove Blocked"]').trigger('click')
  await vi.advanceTimersByTimeAsync(250)
  expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ labels: ['ui'] }))
  expect(list.mock.calls.at(-1)?.[0]?.blocked).toBeFalsy()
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

it('requires a fresh sharing choice when switching projects', async () => {
  const { wrapper, api, project } = await setup('board')
  await wrapper.findAll('button').find(row => row.text() === 'Share board')!.trigger('click')
  await wrapper.get('[aria-label="Project"]').trigger('click')
  await flushPromises()
  const create = vi.spyOn(api, 'createBoard')
  await wrapper.get('input[aria-label="New board"]').setValue('Private')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(create).toHaveBeenCalledExactlyOnceWith({ name: 'Private', projectId: project.id, scope: BoardScope.PERSONAL })
})

it('creates one board and preserves the next name typed during creation', async () => {
  const { wrapper, api } = await setup('board')
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof api.createBoard>>>()
  const create = vi.spyOn(api, 'createBoard').mockReturnValueOnce(delayed.promise)
  const field = wrapper.get<HTMLInputElement>('input[aria-label="New board"]')
  await field.setValue(' Board one ')
  const form = wrapper.get('form')
  await form.trigger('submit')
  await form.trigger('submit')
  await field.setValue('Board two')
  delayed.resolve((await api.getBoard('brd_flow')).board)
  await flushPromises()
  expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Board one' }))
  expect(field.element.value).toBe('Board two')
})

it('locks only the submitting stage and keeps its next issue draft', async () => {
  const { wrapper, api } = await setup('board')
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof api.createCard>>>()
  const create = vi.spyOn(api, 'createCard').mockReturnValueOnce(delayed.promise)
  const forms = wrapper.findAll('form').slice(1)
  const first = forms[0]!.get<HTMLInputElement>('input')
  await first.setValue('First')
  await forms[0]!.trigger('submit')
  await forms[0]!.trigger('submit')
  await first.setValue('Next')
  await forms[1]!.get('input').setValue('Second')
  await forms[1]!.trigger('submit')
  delayed.resolve((await api.getBoard('brd_flow')).cards[0]!)
  await flushPromises()
  expect(create.mock.calls.map(([draft]) => draft.title)).toEqual(['First', 'Second'])
  expect(first.element.value).toBe('Next')
})

it('retains the saved view draft on failure and retries without overlapping writes', async () => {
  const { wrapper, api } = await setup()
  const delayed = Promise.withResolvers<never>()
  const save = vi.spyOn(api, 'saveView').mockReturnValueOnce(delayed.promise)
  const field = wrapper.get<HTMLInputElement>('input[aria-label="Name of the view"]')
  await field.setValue(' Filter ')
  const form = wrapper.get('form')
  await form.trigger('submit')
  await form.trigger('submit')
  delayed.reject(new Error('Retry'))
  await flushPromises()
  expect(save).toHaveBeenCalledOnce()
  expect(field.element.value).toBe(' Filter ')
  await form.trigger('submit')
  await flushPromises()
  expect(save).toHaveBeenCalledTimes(2)
  expect(field.element.value).toBe('')
})

it('locks a saved view during removal and allows retry after failure', async () => {
  const { wrapper, api } = await setup()
  const delayed = Promise.withResolvers<undefined>()
  const remove = vi.spyOn(api, 'deleteView').mockReturnValueOnce(delayed.promise)
  await wrapper.get('[aria-label="Remove Second view"]').trigger('click')
  expect(remove).not.toHaveBeenCalled()
  const button = wrapper.get('[aria-label="Confirm delete"]')
  await Promise.all([button.trigger('click'), button.trigger('click')])
  await flushPromises()
  expect(remove).toHaveBeenCalledOnce()
  expect(button.attributes('disabled')).toBeDefined()
  delayed.reject(new Error('Try again'))
  await flushPromises()
  expect(wrapper.find('[role=alert]').exists()).toBe(true)
  expect(button.attributes('disabled')).toBeUndefined()
  await button.trigger('click')
  await flushPromises()
  expect(remove).toHaveBeenCalledTimes(2)
  expect(wrapper.find('[aria-label="Remove Second view"]').exists()).toBe(false)
})

it.each(['success', 'failure'])('ignores late removal %s from a previous connection', async (outcome) => {
  const { wrapper, api } = await setup()
  const delayed = Promise.withResolvers<undefined>()
  vi.spyOn(api, 'deleteView').mockReturnValueOnce(delayed.promise)
  await wrapper.get('[aria-label="Remove Second view"]').trigger('click')
  await wrapper.get('[aria-label="Confirm delete"]').trigger('click')
  await flushPromises()
  const active = markRaw(new MockTransport())
  const views = vi.spyOn(active.issues(), 'listViews')
  useSessionStore().transport = active
  await flushPromises()
  expect(views).toHaveBeenCalledOnce()
  if (outcome === 'success') delayed.resolve(undefined)
  else delayed.reject(new Error('Previous workspace'))
  await flushPromises()
  expect(views).toHaveBeenCalledOnce()
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
})

it('retires the previous board immediately while another project loads', async () => {
  const { wrapper, api } = await setup('board')
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof api.listBoards>>>()
  vi.spyOn(api, 'listBoards').mockReturnValueOnce(pending.promise)
  expect(wrapper.find('article').exists()).toBe(true)
  await wrapper.get('[aria-label="Project"]').trigger('click')
  expect(wrapper.find('article').exists()).toBe(false)
  expect(wrapper.text()).not.toContain('Sync now')
  pending.resolve([])
  await flushPromises()
})

it('locks board synchronization until the resulting card refresh finishes', async () => {
  const { wrapper, api } = await setup('board')
  const snapshot = await api.getBoard('brd_flow')
  const delayed = Promise.withResolvers<typeof snapshot>()
  const sync = vi.spyOn(api, 'syncBoard').mockResolvedValue(0)
  const read = vi.spyOn(api, 'getBoard').mockReturnValueOnce(delayed.promise)
  const button = wrapper.findAll('button').find(row => row.text() === 'Sync now')!
  await Promise.all([button.trigger('click'), button.trigger('click')])
  await flushPromises()
  expect(sync).toHaveBeenCalledOnce()
  expect(read).toHaveBeenCalledOnce()
  expect(button.attributes('disabled')).toBeDefined()
  delayed.resolve(snapshot)
  await flushPromises()
  expect(button.attributes('disabled')).toBeUndefined()
})

it.each(['success', 'failure'])('ignores delayed board sync %s after reconnecting to a matching board ID', async (outcome) => {
  const { wrapper, api } = await setup('board')
  const pending = Promise.withResolvers<number>()
  vi.spyOn(api, 'syncBoard').mockReturnValueOnce(pending.promise)
  await wrapper.findAll('button').find(row => row.text() === 'Sync now')!.trigger('click')
  const active = markRaw(new MockTransport())
  const read = vi.spyOn(active.issues(), 'getBoard')
  useSessionStore().transport = active
  await flushPromises()
  expect(read).toHaveBeenCalledOnce()
  if (outcome === 'success') pending.resolve(1)
  else pending.reject(new Error('Previous board failed'))
  await flushPromises()
  expect(read).toHaveBeenCalledOnce()
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
})

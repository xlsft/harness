// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, h, markRaw, ref, Suspense } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import IssuesDetail from '~/components/issues/Detail.vue'
import { ProjectScope, type Card } from '~/lib/issues/types'
import { useIssuesStore } from '~/stores/issues.store'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/test/fixtures/transport'
import UiTextarea from '~~/modules/ui/components/form/textarea/Textarea.vue'

afterEach(() => vi.unstubAllGlobals())

function mountDetail() {
  const pinia = createPinia()
  setActivePinia(pinia)
  vi.stubGlobal('useRoute', () => ({ path: '/issues', query: {} }))
  for (const [name, value] of Object.entries({ ref, computed, useSessionStore, tt })) vi.stubGlobal(name, value)
  const session = useSessionStore()
  const client = markRaw(new MockTransport())
  session.transport = client
  const api = client.issues()
  const issues = useIssuesStore()
  const selected = ref<string>('crd_1')
  const changed = vi.fn()
  const close = vi.fn()
  const wrapper = mount({
    render: () => h(Suspense, null, {
      default: () => h(IssuesDetail, {
        key: selected.value, id: selected.value, projectScope: ProjectScope.GLOBAL, onChanged: changed, onClose: close
      })
    })
  }, {
    global: {
      plugins: [pinia],
      components: { UiTextarea },
      mocks: { tt },
      stubs: { AppExternalLink: true, UiButton: { template: '<button><slot /></button>' }, UiNotice: { template: '<div role="alert"><slot /></div>' }, UiSelect: true, UiInput: true }
    }
  })
  return { api, issues, selected, changed, close, wrapper }
}

it('does not reopen the previous card after a delayed save', async () => {
  const { api, issues, selected, changed, wrapper } = mountDetail()
  try {
    await flushPromises()
    const update = Promise.withResolvers<Card>()
    const save = vi.spyOn(api, 'updateCard').mockReturnValueOnce(update.promise)
    const read = vi.spyOn(api, 'getCard')
    const original = issues.detail!.card
    const field = wrapper.get('textarea')
    field.element.value = 'Revised'
    await field.trigger('input')
    expect(save).not.toHaveBeenCalled()
    await field.trigger('change')
    expect(save).toHaveBeenCalledExactlyOnceWith('crd_1', { description: 'Revised' })

    selected.value = 'crd_2'
    await flushPromises()
    expect(issues.detail?.card.id).toBe('crd_2')
    update.resolve({ ...original, description: 'Revised' })
    await flushPromises()

    expect(read).toHaveBeenCalledExactlyOnceWith('crd_2')
    expect(issues.detail?.card.id).toBe('crd_2')
    expect(changed).not.toHaveBeenCalled()
  } finally {
    wrapper.unmount()
  }
})

it('does not refresh a reused card ID through a different connection', async () => {
  const { api, issues, changed, wrapper } = mountDetail()
  try {
    await flushPromises()
    const update = Promise.withResolvers<Card>()
    vi.spyOn(api, 'updateCard').mockReturnValueOnce(update.promise)
    const original = issues.detail!.card
    await wrapper.get('textarea').setValue('Revised')

    const next = markRaw(new MockTransport())
    useSessionStore().transport = next
    await issues.loadDetail('crd_1')
    const read = vi.spyOn(next.issues(), 'getCard')
    update.resolve({ ...original, description: 'Revised' })
    await flushPromises()

    expect(read).not.toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()
  } finally {
    wrapper.unmount()
  }
})

it('refreshes the open card and notifies its owner after a successful edit', async () => {
  const { api, issues, changed, wrapper } = mountDetail()
  try {
    await flushPromises()
    const read = vi.spyOn(api, 'getCard')
    await wrapper.get('textarea').setValue('Revised')
    await flushPromises()

    expect(read).toHaveBeenCalledExactlyOnceWith('crd_1')
    expect(issues.detail?.card.description).toBe('Revised')
    expect(changed).toHaveBeenCalledOnce()
  } finally {
    wrapper.unmount()
  }
})

it('requires confirmation and rechecks management rights before deleting a comment', async () => {
  const { api, issues, wrapper } = mountDetail()
  try {
    await flushPromises()
    await api.comment('crd_1', 'Review me')
    await issues.loadDetail('crd_1')
    const remove = vi.spyOn(api, 'deleteComment')
    await wrapper.get('[aria-label="Remove this comment"]').trigger('click')
    expect(remove).not.toHaveBeenCalled()
    const board = await api.getBoard('brd_flow')
    vi.spyOn(api, 'getBoard').mockResolvedValueOnce({ ...board, board: { ...board.board, canConfigure: false } })
    await issues.loadDetail('crd_1')
    await flushPromises()
    expect(wrapper.find('[aria-label="Confirm delete"]').exists()).toBe(false)
    expect(remove).not.toHaveBeenCalled()
  } finally {
    wrapper.unmount()
  }
})

it('submits a comment once and preserves text entered during the request', async () => {
  const { api, changed, wrapper } = mountDetail()
  try {
    await flushPromises()
    const pending = Promise.withResolvers<undefined>()
    const comment = vi.spyOn(api, 'comment').mockReturnValueOnce(pending.promise)
    const field = wrapper.get<HTMLTextAreaElement>('textarea[aria-label="Add a comment"]')
    const form = wrapper.findAll('form').at(-1)!
    await field.setValue('  first  ')
    await Promise.all([form.trigger('submit'), form.trigger('submit')])
    await flushPromises()
    expect(comment).toHaveBeenCalledExactlyOnceWith('crd_1', '  first  ')
    await field.setValue('next')
    pending.resolve(undefined)
    await flushPromises()
    expect(field.element.value).toBe('next')
    expect(changed).toHaveBeenCalledOnce()
  } finally {
    wrapper.unmount()
  }
})

it('does not close the next card when a confirmed deletion finishes late', async () => {
  const { api, selected, changed, close, wrapper } = mountDetail()
  try {
    await flushPromises()
    const pending = Promise.withResolvers<undefined>()
    const remove = vi.spyOn(api, 'deleteCard').mockReturnValueOnce(pending.promise)
    const button = wrapper.findAll('button').find(row => row.text() === 'Delete')!
    await button.trigger('click')
    expect(remove).not.toHaveBeenCalled()
    await Promise.all([button.trigger('click'), button.trigger('click')])
    await flushPromises()
    expect(remove).toHaveBeenCalledExactlyOnceWith('crd_1')
    selected.value = 'crd_2'
    await flushPromises()
    pending.resolve(undefined)
    await flushPromises()
    expect(close).not.toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()
  } finally {
    wrapper.unmount()
  }
})

it('retires an old edit during the detail refresh before notifying the workspace', async () => {
  const { api, issues, selected, changed, wrapper } = mountDetail()
  try {
    await flushPromises()
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof api.getCard>>>()
    const original = issues.detail!
    const read = vi.spyOn(api, 'getCard').mockReturnValueOnce(pending.promise)
    await wrapper.get('textarea').setValue('Updated')
    await flushPromises()
    expect(read).toHaveBeenCalledOnce()
    selected.value = 'crd_2'
    await flushPromises()
    pending.resolve(original)
    await flushPromises()
    expect(changed).not.toHaveBeenCalled()
    expect(issues.detail?.card.id).toBe('crd_2')
  } finally {
    wrapper.unmount()
  }
})

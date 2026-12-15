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
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import UiTextarea from '~~/modules/ui/components/form/textarea/Textarea.vue'

afterEach(() => vi.unstubAllGlobals())

function mountDetail() {
  const pinia = createPinia()
  setActivePinia(pinia)
  vi.stubGlobal('useRoute', () => ({ path: '/issues', query: {} }))
  for (const [name, value] of Object.entries({ ref, computed, useSessionStore, tt })) vi.stubGlobal(name, value)
  const session = useSessionStore()
  session.transport = markRaw(new MockTransport())
  const api = session.transport.issues()
  const issues = useIssuesStore()
  const selected = ref<string>('crd_1')
  const changed = vi.fn()
  const wrapper = mount({
    render: () => h(Suspense, null, {
      default: () => h(IssuesDetail, {
        key: selected.value, id: selected.value, projectScope: ProjectScope.GLOBAL, onChanged: changed
      })
    })
  }, {
    global: {
      plugins: [pinia],
      components: { UiTextarea },
      mocks: { tt },
      stubs: { AppExternalLink: true, UiButton: true, UiNotice: true, UiSelect: true, UiInput: true }
    }
  })
  return { api, issues, selected, changed, wrapper }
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

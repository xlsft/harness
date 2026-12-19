// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, h, markRaw, ref, Suspense } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import IssuesTrackerBinding from '~/components/issues/TrackerBinding.vue'
import { TrackerConnectionScope } from '~/lib/issues/types'
import BoardForm from '~/components/issues/BoardForm.vue'
import { useIssuesStore } from '~/stores/issues.store'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/test/fixtures/transport'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

async function setup() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const client = markRaw(new MockTransport())
  useSessionStore().transport = client
  const api = client.issues()
  const project = (await api.listProjects())[0]!
  const board = (await api.listBoards(project.id))[0]!
  for (const [key, value] of Object.entries({ computed, ref, tt })) vi.stubGlobal(key, value)
  await useIssuesStore().loadBoard(board.id)
  const wrapper = mount({
    render: () => h(Suspense, null, { default: () => h(BoardForm, { project, board }) })
  }, {
    global: {
      plugins: [pinia],
      mocks: { tt },
      components: { IssuesTrackerBinding, UiInput, UiButton },
      stubs: { IssuesEditor: { template: '<div><slot /></div>' }, UiSelect: true, UiIcon: true, UiNotice: true, UiEmpty: true }
    }
  })
  await flushPromises()
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  return { wrapper, api, click }
}

it('permits removing only empty stages', async () => {
  const { wrapper } = await setup()
  expect(wrapper.get('[aria-label="Remove Queue"]').attributes('disabled')).toBeDefined()
  expect(wrapper.get('[aria-label="Remove Done"]').attributes('disabled')).toBeUndefined()
})

it('keeps a pending query attached to its input across stage moves', async () => {
  const { wrapper, api, click } = await setup()
  const hits = await api.searchConnection({ scope: TrackerConnectionScope.ADMIN, id: 'tc_company' }, 'Stage: Backlog')
  const pending = Promise.withResolvers<typeof hits>()
  vi.spyOn(api, 'searchConnection').mockReturnValueOnce(pending.promise)
  await click('Test')
  await wrapper.get('[aria-label="Move Queue later"]').trigger('click')
  pending.resolve(hits)
  await flushPromises()
  expect(wrapper.text()).toContain('DEMO-9')
  await wrapper.get('[aria-label="Query"]').setValue('another')
  expect(wrapper.text()).not.toContain('DEMO-9')
})

it('retires field hints when the requested project changes during a read', async () => {
  const { wrapper, api, click } = await setup()
  const fields = await api.listFields({ scope: TrackerConnectionScope.ADMIN, id: 'tc_company' }, 'first')
  const pending = Promise.withResolvers<typeof fields>()
  vi.spyOn(api, 'listFields').mockReturnValueOnce(pending.promise)
  const project = wrapper.get('[aria-label="Project to read fields from"]')
  await project.setValue('first')
  await click('Load fields')
  await project.setValue('second')
  pending.resolve(fields)
  await flushPromises()
  expect(wrapper.find('datalist option').exists()).toBe(false)
  await click('Load fields')
  await flushPromises()
  expect(wrapper.get('datalist option').attributes('value')).toBe('Stage')
})

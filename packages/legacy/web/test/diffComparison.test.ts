// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import Comparison from '~/components/diff/Comparison.vue'
import UiInput from '../modules/ui/components/form/input/Input.vue'

vi.mock('virtua/vue', () => ({ Virtualizer: { props: ['data'], template: '<div><slot v-for="item in data" :item="item" /></div>' } }))
const listBases = vi.hoisted(() => vi.fn())
vi.mock('~/stores/files.store', () => ({ useFilesStore: () => ({ listBases }) }))
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => ({ version: 1 }) }))

it('filters the active repository and discards late choices from the last one', async () => {
  const previous = Promise.withResolvers<unknown>()
  const bases = (name: string) => ({ inGit: true, branches: [{ name }], commits: [] })
  listBases.mockReturnValueOnce(previous.promise).mockResolvedValueOnce(bases('new'))
  const wrapper = mount(Comparison, {
    props: { sessionId: 'one', title: 'Diff', remote: false, base: { kind: 'all' } },
    global: {
      mocks: { tt: (key: string) => key },
      components: { UiInput },
      stubs: {
        UiMenu: { template: '<div><button class="open" @click="$emit(\'update:open\', true)">Open</button><slot /></div>' },
        UiMenuItem: { template: '<button><slot /></button>' },
        UiIcon: true,
        UPopover: { template: '<div><slot name="content" /></div>' }
      }
    }
  })
  await wrapper.get('.open').trigger('click')
  await wrapper.setProps({ sessionId: 'two' })
  await wrapper.get('.open').trigger('click')
  await flushPromises()
  previous.resolve(bases('old'))
  await flushPromises()
  expect(wrapper.text()).toContain('new')
  expect(wrapper.text()).not.toContain('old')
  await wrapper.get('input').setValue('main')
  expect(wrapper.text()).not.toContain('new')
  await wrapper.get('input').setValue('NE')
  await wrapper.findAll('button').find(button => button.text() === 'new')!.trigger('click')
  expect(wrapper.emitted('pick')).toEqual([[{ kind: 'ref', ref: 'new' }]])
  await wrapper.setProps({ remote: true })
  await wrapper.get('.open').trigger('click')
  expect(listBases.mock.calls).toEqual([['one'], ['two']])
})

// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { tt } from '~~/modules/locales/runtime'
import DiffPane from '~/components/diff/Pane.vue'
import { createSessionState } from '~/lib/session/reducer'

const sessionFileDiff = vi.hoisted(() => vi.fn())

vi.mock('virtua/vue', () => ({
  VList: { props: ['data'], template: '<slot v-for="row in data" :item="row" />' }
}))
vi.mock('~/stores/files.store', () => ({
  useFilesStore: () => ({ sessionFileDiff, diff: async () => ({ notModified: true }) })
}))
vi.mock('~/stores/connection.store', () => ({
  useConnectionStore: () => ({ version: 1 })
}))

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.removeItem('harness-diff-view')
})

function cachedPane() {
  for (const [name, fn] of Object.entries({ computed, onBeforeUnmount, onMounted, ref, watch })) vi.stubGlobal(name, fn)
  vi.stubGlobal('usePanes', () => ({}))
  vi.stubGlobal('useSessionStore', () => ({}))
  vi.stubGlobal('useShow', () => ({ target: ref() }))
  vi.stubGlobal('useState', (key: string, init: () => unknown) => ref(key === 'diff-measured'
    ? { session: { version: 'cached', large: true, files: [{ path: '/file', add: 3, del: 2 }, { path: '/other', add: 1, del: 0 }] } }
    : init()))
  return mount(DiffPane, {
    props: { session: createSessionState('session') },
    global: {
      mocks: { tt },
      stubs: {
        DiffComparison: true, DiffFileHeader: true, UiIconButton: true, UiIcon: true, UiEmpty: true, DiffView: true,
        UiMenu: { template: '<div><slot /></div>' },
        UiMenuItem: { props: ['checked'], template: '<button :aria-checked="checked"><slot /></button>' },
        UiPanel: { template: '<section><slot name="title" /><slot name="actions" /><slot /></section>' }
      }
    }
  })
}

it('reopens a cached large diff with collapsed files before fetching any hunks', () => {
  const wrapper = cachedPane()
  expect(wrapper.text()).toContain('Changes')
  expect(wrapper.text()).toContain('2 files changed')
  expect(wrapper.get('.text-ok').text()).toBe('+4')
  expect(wrapper.get('.text-bad').text()).toBe('−2')
  expect(sessionFileDiff).not.toHaveBeenCalled()
  wrapper.unmount()
})

it('restores the review layout and persists changes from the shared layout menu', async () => {
  localStorage.setItem('harness-diff-view', 'split')
  const wrapper = cachedPane()
  const choices = wrapper.findAll('[role="menuitemradio"]')
  expect(choices.map(choice => choice.text())).toEqual(['Unified', 'Split'])
  expect(choices[1]!.attributes('aria-checked')).toBe('true')
  await choices[0]!.trigger('click')
  expect(choices[0]!.attributes('aria-checked')).toBe('true')
  expect(localStorage.getItem('harness-diff-view')).toBe('unified')
  wrapper.unmount()
})

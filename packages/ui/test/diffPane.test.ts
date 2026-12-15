// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { tt } from '~~/modules/locales/runtime'
import DiffPane from '~/components/diff/Pane.vue'
import { createSessionState } from '~/lib/session/reducer'

const fileDiff = vi.hoisted(() => vi.fn())

vi.mock('virtua/vue', () => ({
  VList: { props: ['data'], template: '<slot v-for="row in data" :item="row" />' }
}))
vi.mock('~/stores/files.store', () => ({
  useFilesStore: () => ({ fileDiff, diff: async () => ({ notModified: true }) })
}))
vi.mock('~/stores/connection.store', () => ({
  useConnectionStore: () => ({ version: 1 })
}))

afterEach(() => vi.unstubAllGlobals())

it('reopens a cached large diff with collapsed files before fetching any hunks', () => {
  for (const [name, fn] of Object.entries({ computed, onBeforeUnmount, onMounted, ref, watch })) vi.stubGlobal(name, fn)
  vi.stubGlobal('usePanes', () => ({}))
  vi.stubGlobal('useSessionStore', () => ({}))
  vi.stubGlobal('useShow', () => ({ target: ref() }))
  vi.stubGlobal('useState', (key: string, init: () => unknown) => ref(key === 'diff-measured'
    ? { session: { version: 'cached', large: true, files: [{ path: '/file', add: 3, del: 2 }, { path: '/other', add: 1, del: 0 }] } }
    : init()))
  const wrapper = mount(DiffPane, {
    props: { session: createSessionState('session') },
    global: {
      mocks: { tt },
      stubs: {
        DiffComparison: true, DiffFileHeader: true, UiIconButton: true, UiIcon: true, UiMenu: true, UiEmpty: true, UiMenuItem: true, TranscriptDiffView: true,
        UiPanel: { template: '<section><slot name="title" /><slot name="actions" /><slot /></section>' }
      }
    }
  })
  expect(wrapper.text()).toContain('Changes')
  expect(wrapper.text()).toContain('2 files changed')
  expect(wrapper.get('.text-ok').text()).toBe('+4')
  expect(wrapper.get('.text-bad').text()).toBe('−2')
  expect(fileDiff).not.toHaveBeenCalled()
  wrapper.unmount()
})

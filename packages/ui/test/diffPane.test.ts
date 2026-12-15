// @vitest-environment happy-dom
import { shallowMount } from '@vue/test-utils'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import DiffPane from '~/components/diff/Pane.vue'
import { createSessionState } from '~/lib/session/reducer'

const fileDiff = vi.hoisted(() => vi.fn())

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
    ? { session: { version: 'cached', large: true, files: [{ path: '/file' }] } }
    : init()))
  const wrapper = shallowMount(DiffPane, {
    props: { session: createSessionState('session') },
    global: {
      mocks: { tt: (key: string) => key },
      stubs: { DiffComparison: true, DiffFileHeader: true, UiIconButton: true, UiIcon: true, UiMenuItem: true, TranscriptDiffSummary: true, TranscriptDiffView: true, UiPanel: { template: '<section><slot name="title" /><slot name="actions" /><slot /></section>' } }
    }
  })
  expect(wrapper.text()).toContain('Changes')
  expect(fileDiff).not.toHaveBeenCalled()
  wrapper.unmount()
})

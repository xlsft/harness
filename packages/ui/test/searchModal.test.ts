// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, onBeforeUnmount, reactive, ref, useTemplateRef, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SearchModal from '~/components/search/Modal.vue'
import { tt } from '~~/modules/locales/runtime'
import UiModal from '../modules/ui/components/overlay/modal/Modal.vue'
import UiInput from '../modules/ui/components/form/input/Input.vue'
import UiTabs from '../modules/ui/components/navigation/tabs/Tabs.vue'
import UiEmpty from '../modules/ui/components/feedback/empty/Empty.vue'

const connection = reactive({ version: 0 })
const search = { findTranscripts: vi.fn(), findArtifacts: vi.fn(), findFiles: vi.fn() }
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
vi.mock('~/stores/search.store', () => ({ useSearchStore: () => search }))

afterEach(() => {
  connection.version = 0
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

function setup(context: string) {
  const navigate = vi.fn()
  const select = vi.fn()
  const open = ref<boolean>(false)
  const prefill = ref<string>(context)
  const current = reactive({ meta: { id: 'session', remote: false } })
  for (const [name, value] of Object.entries({
    computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch, tt,
    useSearch: () => ({ open, prefill }),
    useSettingsModal: () => ({}),
    useShow: () => ({}),
    useArtifactOpen: () => ({}),
    useRoute: () => ({ path: '/', query: { new: '1' } }),
    navigateTo: navigate,
    useSessionStore: () => ({ open: select, current, orderedSessions: [{ meta: { id: 's', title: 'Existing', cwd: '/project' } }], sessions: {} }),
    defineShortcuts: vi.fn()
  })) vi.stubGlobal(name, value)
  const wrapper = mount(SearchModal, {
    attachTo: document.body,
    global: {
      mocks: { tt },
      components: { UiModal, UiInput, UiEmpty, UiTabs },
      stubs: { teleport: true, UiIconButton: true, UiKeys: true, UiIcon: true }
    }
  })
  return { wrapper, open, navigate, select, current }
}

it('leaves the new-session form when selecting a session in search', async () => {
  const { wrapper, open, navigate, select } = setup('@sessions ')
  try {
    open.value = true
    await flushPromises()
    expect(wrapper.text()).toContain('Existing')
    await wrapper.get('input[type=search]').trigger('keydown', { key: 'Enter' })
    expect(select).toHaveBeenCalledWith('s')
    expect(open.value).toBe(false)
    expect(navigate).toHaveBeenCalledWith({ path: '/', query: { session: 's' } })
  } finally {
    wrapper.unmount()
  }
})

it('focuses search on opening and changing scope, shows no matches and closes on Escape', async () => {
  const { wrapper, open } = setup('@artifacts ')
  try {
    open.value = true
    await flushPromises()
    const input = wrapper.get('input[type=search]')
    expect(document.activeElement).toBe(input.element)
    expect(wrapper.text()).toContain(tt('Nothing published yet.'))
    const tab = wrapper.findAll('[role=tab]').find(button => button.text() === tt('Code'))!
    ;(tab.element as HTMLButtonElement).focus()
    await tab.trigger('click')
    await flushPromises()
    expect(document.activeElement).toBe(input.element)
    expect(wrapper.text()).toContain(tt('Type to find files in this session.'))
    await input.setValue('missing.txt')
    expect(wrapper.text()).toContain(tt('Nothing matches.'))
    await input.trigger('keydown', { key: 'Escape' })
    expect(open.value).toBe(false)
  } finally {
    wrapper.unmount()
  }
})

it('wraps scopes with horizontal arrows and keeps caret movement in a nonempty query', async () => {
  const { wrapper, open } = setup('')
  try {
    open.value = true
    await flushPromises()
    const input = wrapper.get('input[type=search]')
    const scope = () => wrapper.get('[role=tab][aria-selected=true]').text()
    await input.trigger('keydown', { key: 'ArrowLeft' })
    expect(scope()).toBe(tt('Artifacts'))
    await input.setValue('report')
    await input.trigger('keydown', { key: 'ArrowRight' })
    expect(scope()).toBe(tt('Artifacts'))
    await input.trigger('keydown', { key: 'ArrowRight', altKey: true })
    expect(scope()).toBe(tt('All'))
  } finally {
    wrapper.unmount()
  }
})

it('removes old transcript hits before the next connection starts its debounced search', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  connection.version = 1
  const late = Promise.withResolvers<unknown[]>()
  search.findTranscripts
    .mockResolvedValueOnce([{ sessionId: 'first', title: 'First server' }])
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce([{ sessionId: 'third', title: 'Third server' }])
  const { wrapper, open } = setup('@sessions report')
  try {
    open.value = true
    await nextTick()
    await vi.advanceTimersByTimeAsync(200)
    expect(wrapper.text()).toContain('First server')
    connection.version = 2
    await nextTick()
    expect(wrapper.text()).not.toContain('First server')
    await vi.advanceTimersByTimeAsync(200)
    connection.version = 3
    await nextTick()
    await vi.advanceTimersByTimeAsync(200)
    late.resolve([{ sessionId: 'second', title: 'Second server' }])
    await flushPromises()
    expect(wrapper.text()).toContain('Third server')
    expect(wrapper.text()).not.toContain('Second server')
    expect(search.findTranscripts).toHaveBeenCalledWith('report', 50)
    expect(search.findArtifacts).not.toHaveBeenCalled()
  } finally {
    wrapper.unmount()
  }
})

it('invalidates file hits independently and cancels delayed catalog reads on close', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  connection.version = 1
  search.findFiles.mockResolvedValueOnce(['/first.txt'])
  const { wrapper, open, current } = setup('report')
  try {
    open.value = true
    await flushPromises()
    expect(search.findFiles).toHaveBeenCalledWith('session', 'report', 6)
    expect(wrapper.text()).toContain('first.txt')
    current.meta.remote = true
    await nextTick()
    expect(wrapper.text()).not.toContain('first.txt')
    open.value = false
    await nextTick()
    await vi.advanceTimersByTimeAsync(200)
    expect(search.findTranscripts).not.toHaveBeenCalled()
    expect(search.findArtifacts).not.toHaveBeenCalled()
  } finally {
    wrapper.unmount()
  }
})

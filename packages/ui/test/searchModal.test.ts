// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SearchModal from '~/components/search/Modal.vue'
import { tt } from '~~/modules/locales/runtime'
import UiModal from '../modules/ui/components/overlay/modal/Modal.vue'
import UiInput from '../modules/ui/components/form/input/Input.vue'
import UiTabs from '../modules/ui/components/navigation/tabs/Tabs.vue'
import UiEmpty from '../modules/ui/components/feedback/empty/Empty.vue'

vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => ({ version: 0 }) }))
vi.mock('~/stores/search.store', () => ({ useSearchStore: () => ({}) }))

afterEach(() => vi.unstubAllGlobals())

it('focuses search on opening and changing scope, shows no matches and closes on Escape', async () => {
  const open = ref<boolean>(false)
  const prefill = ref<string>('@artifacts ')
  for (const [name, value] of Object.entries({
    computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch, tt,
    useSearch: () => ({ open, prefill }),
    useSettingsModal: () => ({}),
    useShow: () => ({}),
    useArtifactOpen: () => ({}),
    useSessionStore: () => ({ orderedSessions: [], sessions: {} }),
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

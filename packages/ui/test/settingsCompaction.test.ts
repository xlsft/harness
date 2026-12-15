// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { useSessionStore } from '~/stores/session.store'
import { usePreferencesStore } from '~/stores/preferences.store'
import { markRaw, computed, defineComponent, h, onMounted, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsSessionsCompaction from '~/components/settings/sessions/Compaction.vue'
import UiSettingsToggle from '../modules/ui/components/layout/settings-toggle/SettingsToggle.vue'
import UiSettingsSelect from '../modules/ui/components/layout/settings-select/SettingsSelect.vue'
import UiSettingsSection from '../modules/ui/components/layout/settings-section/SettingsSection.vue'
import UiNotice from '../modules/ui/components/feedback/notice/Notice.vue'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import { tt } from '~~/modules/locales/runtime'

const SelectStub = defineComponent({
  props: {
    modelValue: { type: String, default: '' },
    options: { type: Array, default: () => [] },
    ariaLabel: { type: String, default: '' }
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () => h('button', { 'aria-label': props.ariaLabel, 'onClick': () => emit('update:modelValue', '75') }, props.modelValue)
  }
})

let wrapper: VueWrapper | undefined
let transport: MockTransport

beforeEach(() => {
  setActivePinia(createPinia())
  transport = new MockTransport({ tick: 0 })
  for (const [name, fn] of Object.entries({ ref, computed, onMounted })) vi.stubGlobal(name, fn)
  useSessionStore().transport = markRaw(transport)
  vi.stubGlobal('usePreferencesStore', usePreferencesStore)
  vi.stubGlobal('tt', tt)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

describe('auto-compact settings', () => {
  it('loads the 95% default and saves another allowed threshold', async () => {
    wrapper = mount(SettingsSessionsCompaction, {
      global: { components: { UiSettingsSelect, UiSettingsSection, UiSettingsToggle, UiNotice }, stubs: { UiSelect: SelectStub }, mocks: { tt } }
    })
    await flushPromises()
    const select = wrapper.getComponent(SelectStub)
    expect((select.props('options') as { value: string }[]).map(o => o.value)).toEqual(['95', '75', '50', '25'])
    expect(select.text()).toBe('95')

    await select.trigger('click')
    await flushPromises()
    expect((await transport.getUserPreferences()).autoCompactPct).toBe(75)
    expect(select.text()).toBe('75')
  })
})

import { mount } from '@vue/test-utils'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { vi } from 'vitest'
import SettingsCheckSwitch from '~/components/settings/CheckSwitch.vue'
import SettingsModelsResults from '~/components/settings/models/Results.vue'
import SettingsModelsDiscovery from '~/components/settings/models/Discovery.vue'
import SettingsModelsEnabled from '~/components/settings/models/Enabled.vue'
import SettingsModelsEfforts from '~/components/settings/models/Efforts.vue'
import { ALL_EFFORTS, modelEfforts } from '~/utils/composer'
import SettingsModelsBalance from '~/components/settings/models/Balance.vue'
import SettingsModelsCredentials from '~/components/settings/models/Credentials.vue'
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import SettingsProviderHeader from '~/components/settings/provider/Header.vue'
import Card from '~/components/settings/models/Card.vue'
import type { PresetView, ProviderModelView, ProviderView } from '~/lib/providers/types'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiLevelSlider from '~~/modules/ui/components/form/level-slider/LevelSlider.vue'
import UiToggle from '~~/modules/ui/components/form/toggle/Toggle.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'

const provider: ProviderView = {
  id: 'one', name: 'One', scope: 'personal', group: 'llm', type: 'demo', presetId: 'demo', baseUrl: '',
  keySet: true, keyHint: '123', headerNames: [], enabled: true, allowPrivateNetwork: false, editable: true, models: [],
  credentials: [{ id: 'extra', label: 'Extra', hint: '789', enabled: true, priority: 1, status: 'active' }]
}
const preset: PresetView = {
  id: 'demo', group: 'llm', type: 'demo', name: 'Demo', description: '', icon: '',
  local: false, docsUrl: '', keyUrl: '', baseUrl: '', defaultModels: [], discoversModels: true, fields: []
}

/**
 * Mount a connected provider with independently controlled limits and key operations.
 * @param readProvider Initial limits query, including delayed responses.
 * @returns Card controls, connection state and store doubles.
 */
export function mountProviderCard(readProvider = vi.fn()) {
  const connection = reactive({ version: 1 })
  const limitsStore = { readProvider, setBalanceEstimate: vi.fn() }
  const defaults = { prefs: ref({}), save: vi.fn(), effortOf: vi.fn(), setEffort: vi.fn() }
  const sessions = reactive<{ models: ProviderModelView[] }>({ models: [] })
  const store = {
    setModelEfforts: vi.fn(),
    discover: vi.fn(), addModel: vi.fn(), removeModel: vi.fn(), testProvider: vi.fn(), deleteProvider: vi.fn(),
    addCredential: vi.fn(), updateCredential: vi.fn(), deleteCredential: vi.fn(), update: vi.fn(),
    setModelPricing: vi.fn(), acceptModelPriceChange: vi.fn()
  }
  const dependencies = {
    tt, computed, ALL_EFFORTS, modelEfforts, ref, reactive, watch, onMounted,
    useProvidersStore: () => store,
    useSessionStore: () => sessions,
    useConnectionStore: () => connection,
    useLimitsStore: () => limitsStore,
    useSessionDefaults: () => defaults
  }
  for (const [name, value] of Object.entries(dependencies)) vi.stubGlobal(name, value)
  const wrapper = mount(Card, {
    props: { provider, preset, protocols: [], canManageGlobal: false },
    global: {
      mocks: { tt, ALL_EFFORTS },
      components: { SettingsModelsResults, UiLevelSlider, SettingsModelsDiscovery, SettingsModelsEnabled, SettingsCheckSwitch, SettingsModelsEfforts, UiToggle, UiInput, UiButton, SettingsProviderRemove, SettingsProviderHeader, SettingsModelsCredentials, SettingsModelsBalance },
      stubs: { UiMonogram: true, UiMenu: { template: '<div><slot name="trigger"/><slot/></div>' }, UiMenuItem: { template: '<button><slot/></button>' }, UiIconButton: { props: ['label'], template: '<button :aria-label="label" />' }, UiTabs: true, UiModal: { template: '<div role="dialog"><slot /></div>' }, SettingsModelsCustom: true, SettingsProviderChoice: true, UiIcon: true }
    }
  })
  const click = (name: string) => wrapper.findAll('button').find(button => button.text() === name)!.trigger('click')
  return { wrapper, store, click, provider, preset, limitsStore, connection, defaults, sessions }
}

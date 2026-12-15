import { mount } from '@vue/test-utils'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { vi } from 'vitest'
import SettingsModelsBalance from '~/components/settings/models/Balance.vue'
import SettingsModelsCredentials from '~/components/settings/models/Credentials.vue'
import SettingsProviderHeader from '~/components/settings/provider/Header.vue'
import Card from '~/components/settings/models/Card.vue'
import type { PresetView, ProviderView } from '~/lib/providers/types'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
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
  const limitsStore = { readProvider, saveEstimate: vi.fn() }
  const store = {
    discover: vi.fn(), addModel: vi.fn(), removeModel: vi.fn(), test: vi.fn(), remove: vi.fn(),
    addCredential: vi.fn(), updateCredential: vi.fn(), deleteCredential: vi.fn(), update: vi.fn(),
    setModelPricing: vi.fn(), acceptModelPriceChange: vi.fn()
  }
  const dependencies = {
    tt, computed, ref, reactive, watch, onMounted,
    useProvidersStore: () => store,
    useSessionStore: () => ({ models: [] }),
    useConnectionStore: () => connection,
    useLimitsStore: () => limitsStore,
    useSessionDefaults: () => ({ prefs: ref({}) })
  }
  for (const [name, value] of Object.entries(dependencies)) vi.stubGlobal(name, value)
  const wrapper = mount(Card, {
    props: { provider, preset, protocols: [], canManageGlobal: false },
    global: {
      mocks: { tt },
      components: { UiToggle, UiInput, UiButton, SettingsProviderHeader, SettingsModelsCredentials, SettingsModelsBalance },
      stubs: { SettingsModelsCustom: true, SettingsProviderChoice: true, UiIcon: true }
    }
  })
  const click = (name: string) => wrapper.findAll('button').find(button => button.text() === name)!.trigger('click')
  return { wrapper, store, click, provider, preset, limitsStore, connection }
}

// @vitest-environment happy-dom
import SettingsScope from '~/components/settings/Scope.vue'
import { mount } from '@vue/test-utils'
import { computed, reactive } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import UiSettingsRow from '~~/modules/ui/components/layout/settings-row/SettingsRow.vue'
import UiToggle from '~~/modules/ui/components/form/toggle/Toggle.vue'
import Choice from '~/components/settings/provider/Choice.vue'
import type { ClassifierOverride, PresetView, ProviderView } from '~/lib/providers/types'
import { tt } from '~~/modules/locales/runtime'

const service: ProviderView = {
  id: 'one', name: 'One', scope: 'global', group: 'classifier', type: 'demo', presetId: '', baseUrl: '',
  keySet: true, keyHint: '123', headerNames: [], enabled: true, allowPrivateNetwork: false, editable: false, models: []
}
const builtin: PresetView = {
  id: 'searxng', group: 'search', builtin: true, type: 'searxng', name: 'Search', description: '', icon: '',
  local: true, docsUrl: '', keyUrl: '', baseUrl: '', defaultModels: [], discoversModels: false, fields: []
}

function setup(provider: ProviderView | PresetView, admin = false) {
  const mine: ClassifierOverride = { choice: 'default', providerId: '', llmModel: '' }
  const classifier = reactive({
    settings: admin ? {} : null,
    my: { defaultProviderId: 'one', mine },
    effectiveProviderId: 'one',
    setDefault: vi.fn(),
    setMine: vi.fn()
  })
  const search = {
    settings: { editable: admin, defaultProviderId: 'searxng', myProviderId: '' },
    effectiveProviderId: 'searxng',
    setDefault: vi.fn(),
    setMine: vi.fn()
  }
  vi.stubGlobal('useClassifierStore', () => classifier)
  vi.stubGlobal('useSearchSettingsStore', () => search)
  const wrapper = mount(Choice, {
    props: { provider },
    global: { mocks: { tt }, components: { SettingsScope, UiToggle, UiSettingsRow }, stubs: { UiIcon: true, UiTabs: true } }
  })
  return { classifier, search, wrapper }
}

beforeEach(() => {
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('computed', computed)
})
afterEach(() => vi.unstubAllGlobals())

it('keeps a shared classifier usable without granting permission to edit the default', async () => {
  const { wrapper, classifier, search } = setup(service)
  expect(wrapper.find('ui-tabs-stub').exists()).toBe(false)
  expect(wrapper.text()).not.toContain('default for everyone')
  expect(wrapper.text()).toContain('deciding for you')
  expect(wrapper.findAll('button')).toHaveLength(1)
  const personal = wrapper.get('[aria-label="Use One for me"]')
  await personal.trigger('click')
  expect(classifier.setMine).toHaveBeenCalledWith({ choice: 'provider', providerId: 'one' })
  classifier.my.mine = { choice: 'provider', providerId: 'one', llmModel: '' }
  await wrapper.vm.$nextTick()
  await personal.trigger('click')
  expect(classifier.setMine).toHaveBeenLastCalledWith({ choice: 'default' })
  expect(search.setMine).not.toHaveBeenCalled()
  await wrapper.setProps({ provider: { ...service, scope: 'personal' } })
  expect(wrapper.text()).toBe('')
})

it('allows administrators to unset a disabled classifier without offering it as a personal choice', async () => {
  const { wrapper, classifier } = setup({ ...service, enabled: false }, true)
  expect(wrapper.findAll('button')).toHaveLength(1)
  await wrapper.get('[aria-label="Use One by default for everyone"]').trigger('click')
  expect(classifier.setDefault).toHaveBeenCalledWith('')
})

it('locks the built-in default search but lets the user select it explicitly', async () => {
  const { wrapper, search } = setup(builtin, true)
  expect(wrapper.text()).toContain('searching for you')
  await wrapper.get('[aria-label="Use Search for me"]').trigger('click')
  expect(search.setMine).toHaveBeenCalledWith('searxng')
  wrapper.getComponent('ui-tabs-stub').vm.$emit('update:modelValue', 'server')
  await wrapper.vm.$nextTick()
  expect(wrapper.get<HTMLButtonElement>('[aria-label="Use Search by default for everyone"]').element.disabled).toBe(true)
  expect(search.setDefault).not.toHaveBeenCalled()
})

it('only offers private search providers as personal choices even to administrators', async () => {
  const { wrapper, search } = setup({ ...service, scope: 'personal', group: 'search' }, true)
  expect(wrapper.findAll('button')).toHaveLength(1)
  await wrapper.get('[aria-label="Use One for me"]').trigger('click')
  expect(search.setMine).toHaveBeenCalledWith('one')
  await wrapper.setProps({ provider: { ...service, group: 'search' } })
  wrapper.getComponent('ui-tabs-stub').vm.$emit('update:modelValue', 'server')
  await wrapper.vm.$nextTick()
  await wrapper.get('[aria-label="Use One by default for everyone"]').trigger('click')
  expect(search.setDefault).toHaveBeenCalledWith('one')
})

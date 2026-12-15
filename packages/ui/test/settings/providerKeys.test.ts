// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsModelsCredentials from '~/components/settings/models/Credentials.vue'
import Card from '~/components/settings/models/Card.vue'
import type { PresetView, ProviderView } from '~/lib/providers/types'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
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

function setup() {
  const store = { addCredential: vi.fn(), updateCredential: vi.fn(), deleteCredential: vi.fn(), update: vi.fn() }
  const dependencies = {
    tt, computed, ref, reactive, watch, onMounted,
    useProvidersStore: () => store,
    useSessionStore: () => ({ models: [] }),
    useLimitsStore: () => ({ readProvider: async () => undefined }),
    useSessionDefaults: () => ({ prefs: ref({}) })
  }
  for (const [name, value] of Object.entries(dependencies)) vi.stubGlobal(name, value)
  const wrapper = mount(Card, {
    props: { provider, preset, protocols: [], canManageGlobal: false },
    global: {
      mocks: { tt },
      components: { UiInput, UiButton, SettingsModelsCredentials },
      stubs: { SettingsModelsCustom: true, SettingsProviderChoice: true, UiIcon: true, UiToggle: true }
    }
  })
  const click = (name: string) => wrapper.findAll('button').find(button => button.text() === name)!.trigger('click')
  return { wrapper, store, click }
}

afterEach(() => vi.unstubAllGlobals())

it('never carries a key or label between the primary, additional and named replacement forms', async () => {
  const { wrapper, click, store } = setup()
  await click('Add key')
  await wrapper.get('[aria-label="Key label"]').setValue('label')
  await wrapper.get('input[type=password]').setValue('extra-key')
  await click('Replace key')
  expect(wrapper.findAll('form')).toHaveLength(1)
  expect(wrapper.get<HTMLInputElement>('[aria-label="New API key for One"]').element.value).toBe('')
  await wrapper.get('form').trigger('submit')
  expect(store.update).not.toHaveBeenCalled()
  await wrapper.get('input[type=password]').setValue('main-key')
  await click('Replace')
  expect(wrapper.get<HTMLInputElement>('[aria-label="Replacement API key"]').element.value).toBe('')
  await wrapper.get('input[type=password]').setValue(' replacement ')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(store.updateCredential).toHaveBeenCalledWith('one', 'extra', { apiKey: 'replacement' })
  expect(wrapper.find('form').exists()).toBe(false)
  await click('Add key')
  expect(wrapper.get<HTMLInputElement>('[aria-label="Key label"]').element.value).toBe('')
  wrapper.unmount()
})

it('guards repeated submits and keeps a failed draft available only for the original target', async () => {
  const { wrapper, click, store } = setup()
  const pending = Promise.withResolvers<ProviderView>()
  store.addCredential.mockReturnValueOnce(pending.promise)
  await click('Add key')
  await wrapper.get('[aria-label="Key label"]').setValue(' backup ')
  await wrapper.get('input[type=password]').setValue(' key ')
  await wrapper.get('form').trigger('submit')
  await wrapper.get('form').trigger('submit')
  expect(store.addCredential.mock.calls).toEqual([['one', 'key', 'backup']])
  pending.reject(new Error('[invalid_argument] Try again'))
  await flushPromises()
  expect(wrapper.emitted('error')).toEqual([['Try again']])
  expect(wrapper.get<HTMLInputElement>('input[type=password]').element.value).toBe(' key ')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(store.addCredential).toHaveBeenCalledTimes(2)
  expect(wrapper.emitted('changed')).toHaveLength(1)
  expect(wrapper.find('form').exists()).toBe(false)
  wrapper.unmount()
})

it('clears drafts on permission loss or when the selected credential disappears', async () => {
  const { wrapper, click } = setup()
  await click('Replace')
  await wrapper.get('input[type=password]').setValue('old-secret')
  await wrapper.setProps({ provider: { ...provider, credentials: [] } })
  expect(wrapper.find('form').exists()).toBe(false)
  await click('Replace key')
  await wrapper.get('input[type=password]').setValue('other-secret')
  await wrapper.setProps({ provider: { ...provider, editable: false } })
  expect(wrapper.find('form').exists()).toBe(false)
  await wrapper.setProps({ provider })
  expect(wrapper.find('form').exists()).toBe(false)
  wrapper.unmount()
})

it('updates the primary key as a provider patch and respects cloud restrictions', async () => {
  const { wrapper, click, store } = setup()
  await wrapper.setProps({ preset: { ...preset, cloud: 'aws' } })
  expect(wrapper.text()).not.toContain('Add key')
  await click('Replace key')
  await wrapper.get('input[type=password]').setValue(' main-key ')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(store.update.mock.calls).toEqual([['one', { apiKey: 'main-key' }]])
  expect(store.addCredential).not.toHaveBeenCalled()
  expect(store.updateCredential).not.toHaveBeenCalled()
  expect(wrapper.emitted('changed')).toHaveLength(1)
  expect(wrapper.find('form').exists()).toBe(false)
  wrapper.unmount()
})

it('limits additional key controls to editors while preserving the read-only status', async () => {
  const { wrapper, store, click } = setup()
  await wrapper.setProps({ provider: { ...provider, scope: 'global', editable: false } })
  expect(wrapper.text()).toContain('Extra')
  expect(wrapper.text()).toContain('789')
  expect(wrapper.findAll('button')).toHaveLength(0)
  await wrapper.setProps({ provider })
  const editor = wrapper.getComponent(SettingsModelsCredentials)
  await editor.findAll('button').find(button => button.text() === 'Disable')!.trigger('click')
  await flushPromises()
  expect(store.updateCredential.mock.calls).toEqual([['one', 'extra', { enabled: false }]])
  await click('Delete')
  await flushPromises()
  expect(store.deleteCredential.mock.calls).toEqual([['one', 'extra']])
  expect(wrapper.emitted('changed')).toHaveLength(2)
  wrapper.unmount()
})

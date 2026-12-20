// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import type { ProviderModelView } from '~/lib/providers/types'
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import SettingsProviderHeader from '~/components/settings/provider/Header.vue'
import SearchCard from '~/components/settings/search/Card.vue'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiToggle from '~~/modules/ui/components/form/toggle/Toggle.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import { mountProviderCard } from './providerCard'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('checks a model provider and requires the provider name to disconnect', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { wrapper, click, store } = mountProviderCard()
  store.testProvider.mockResolvedValueOnce({ ok: true, message: 'Ready' })
  await click('Test connection')
  await flushPromises()
  expect(store.testProvider).toHaveBeenCalledWith({ providerId: 'one' }, { signal: expect.any(AbortSignal) })
  expect(wrapper.get('[role=status]').text()).toBe('Ready')
  await click('Disconnect')
  await wrapper.get('[aria-label="Confirm name"]').setValue('Other')
  await click('Confirm')
  await click('Cancel')
  expect(store.deleteProvider).not.toHaveBeenCalled()
  await click('Disconnect')
  await wrapper.get('[aria-label="Confirm name"]').setValue('One')
  await click('Confirm')
  await flushPromises()
  expect(store.deleteProvider).toHaveBeenCalledExactlyOnceWith({ id: 'one' })
  expect(wrapper.emitted('changed')).toHaveLength(1)
  wrapper.unmount()
})

it('keeps search connection edits separate from shared actions and resets the tested status after saving', async () => {
  const { wrapper: model, store, provider } = mountProviderCard()
  const wrapper = mount(SearchCard, {
    props: { provider: { ...provider, id: 'search', group: 'search', type: 'searxng', presetId: '' }, specs: [] },
    global: {
      mocks: { tt },
      components: { UiToggle, UiButton, UiInput, SettingsProviderRemove, SettingsProviderHeader },
      stubs: { UiModal: { template: '<div role="dialog"><slot /></div>' }, SettingsProviderChoice: true, SettingsSearchOptions: true, UiIcon: true }
    }
  })
  const click = (name: string) => wrapper.findAll('button').find(button => button.text() === name)!.trigger('click')
  const test = Promise.withResolvers<{ ok: boolean, message: string }>()
  store.testProvider.mockReturnValueOnce(test.promise)
  await click('Test connection')
  await click('Edit')
  expect(wrapper.find('form').exists()).toBe(false)
  test.resolve({ ok: false, message: 'Unavailable' })
  await flushPromises()
  expect(model.text()).not.toContain('Unavailable')
  expect(wrapper.get('[role=status]').text()).toBe('Unavailable')
  await click('Edit')
  await wrapper.get('input[type=url]').setValue('https://search.example.com')
  store.update.mockRejectedValueOnce(new Error('[unavailable] Not saved'))
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(wrapper.emitted('changed')).toBeUndefined()
  expect(wrapper.get('[role=status]').text()).toBe('Unavailable')
  expect(wrapper.get<HTMLInputElement>('input[type=url]').element.value).toBe('https://search.example.com')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(store.update).toHaveBeenCalledWith('search', { baseUrl: 'https://search.example.com' })
  expect(wrapper.find('[role=status]').exists()).toBe(false)
  store.update.mockRejectedValueOnce(new Error('[unavailable] Retry'))
  await wrapper.get('[aria-label="Enable provider"]').trigger('click')
  await flushPromises()
  expect(wrapper.emitted('error')).toEqual([['Not saved'], ['Retry']])
  expect(wrapper.emitted('changed')).toHaveLength(1)
  wrapper.unmount()
  model.unmount()
})

it('refreshes open model discovery only after a primary key change', async () => {
  const { wrapper, store, click } = mountProviderCard()
  store.discover.mockResolvedValue([])
  store.testProvider.mockResolvedValueOnce({ ok: true, message: 'Ready' })
  await click('Add model')
  await flushPromises()
  await click('Test connection')
  await flushPromises()
  await wrapper.get('[aria-label="API keys"]').trigger('click')
  for (const action of ['Add key', 'Replace key']) {
    await click(action)
    await wrapper.get('input[type=password]').setValue('new-key')
    await wrapper.get('form[aria-label="Edit API key"]').trigger('submit')
    await flushPromises()
    const primary = action === 'Replace key'
    expect(store.discover).toHaveBeenCalledTimes(primary ? 2 : 1)
    expect(wrapper.find('[role=status]').exists()).toBe(false)
  }
  expect(wrapper.emitted('changed')).toHaveLength(2)
  wrapper.unmount()
})

it('keeps unlisted models switchable without repeating filtered or capped discoveries', async () => {
  const { wrapper, store, provider, click } = mountProviderCard()
  const offered = Array.from({ length: 81 }, (_, index) => ({
    name: `Model ${index}`, upstream: `remote-${index}`, contextWindow: 1024, modelIds: []
  }))
  store.discover.mockResolvedValueOnce(offered)
  await wrapper.setProps({ provider: { ...provider, models: [
    { id: 'saved', name: 'Extra', upstream: 'custom', contextWindow: 1024, efforts: [] },
    { id: 'alias', name: 'Last', upstream: 'remote-80', contextWindow: 1024, efforts: [] }
  ] } })
  await click('Add model')
  await flushPromises()
  expect(wrapper.findAll('label button[role=switch]')).toHaveLength(81)
  expect(wrapper.find('[aria-label="Use remote-80"]').exists()).toBe(false)
  await wrapper.get('input[aria-label="Filter models"]').setValue('model 80')
  expect(wrapper.findAll('label button[role=switch]')).toHaveLength(2)
  expect(wrapper.get('[aria-label="Use remote-80"]').attributes('aria-checked')).toBe('true')
  await wrapper.get('[aria-label="Use custom"]').trigger('click')
  expect(store.removeModel).not.toHaveBeenCalled()
  await wrapper.get('[aria-label="Confirm name"]').setValue('Extra')
  await click('Confirm')
  await flushPromises()
  expect(store.removeModel).toHaveBeenCalledWith({ modelId: 'saved' })
  await wrapper.get('input[aria-label="Filter models"]').setValue('remote-1')
  await wrapper.get('[aria-label="Use remote-1"]').trigger('click')
  expect(store.addModel).toHaveBeenCalledWith('one', { upstream: 'remote-1', name: 'Model 1', contextWindow: 1024 })
  expect(store.discover).toHaveBeenCalledOnce()
  wrapper.unmount()
})

it('keeps browser effort choices separate from provider levels and recommendations', async () => {
  const { wrapper, store, sessions, provider, defaults, click } = mountProviderCard()
  const model: ProviderModelView = { id: 'alpha', name: 'Alpha', upstream: 'alpha', contextWindow: 1024, efforts: ['low', 'high'], defaultEffort: 'high' }
  sessions.models.push(model)
  defaults.effortOf.mockReturnValue('low')
  await wrapper.setProps({ provider: { ...provider, models: [model] } })
  await wrapper.get('[aria-label="Use Alpha by default"]').trigger('click')
  expect(defaults.save).toHaveBeenCalledWith('model', 'alpha')
  expect(wrapper.get('[aria-label="Configure Alpha"]').text()).toContain('Default: Low')
  await click('Reasoning effort')
  const local = wrapper.get('[aria-label="Default effort for Alpha"]')
  expect(local.get('input').attributes('aria-valuetext')).toBe('low')
  await local.get('input').setValue('1')
  expect(defaults.setEffort).toHaveBeenCalledWith('alpha', 'high')
  expect(store.setModelEfforts).not.toHaveBeenCalled()

  await click('Effort levels')
  const supported = wrapper.get('[role=group][aria-label="Effort levels Alpha takes"]')
  const recommended = wrapper.get('[aria-label="Effort recommended for Alpha"]')
  expect(recommended.get('[aria-checked=true]').text()).toBe('high')
  const pending = Promise.withResolvers<undefined>()
  store.setModelEfforts.mockReturnValueOnce(pending.promise)
  await supported.findAll('[role=switch]').find(item => item.text() === 'medium')!.trigger('click')
  expect(store.setModelEfforts).toHaveBeenLastCalledWith('alpha', ['low', 'medium', 'high'], undefined)
  expect(recommended.get('button').attributes('disabled')).toBeDefined()
  pending.resolve(undefined)
  await flushPromises()
  await recommended.get('button').trigger('click')
  await flushPromises()
  expect(store.setModelEfforts).toHaveBeenLastCalledWith('alpha', ['low', 'high'], 'low')
  await click('none')
  await flushPromises()
  expect(store.setModelEfforts).toHaveBeenLastCalledWith('alpha', ['low', 'high'], '')
  expect(wrapper.emitted('changed')).toHaveLength(3)
  wrapper.unmount()
})

it('confirms the selected model before removing it and keeps the provider connected', async () => {
  const { wrapper, provider, store, click } = mountProviderCard()
  const model: ProviderModelView = { id: 'a', name: 'Alpha', upstream: 'alpha', contextWindow: 1024, efforts: [] }
  await wrapper.setProps({ provider: { ...provider, models: [model] } })
  await click('Remove model')
  expect(store.removeModel).not.toHaveBeenCalled()
  await click('Cancel')
  expect(wrapper.find('[role=dialog]').exists()).toBe(false)
  await click('Remove model')
  await wrapper.get('[aria-label="Confirm name"]').setValue('Alpha')
  await click('Confirm')
  await flushPromises()
  expect(store.removeModel).toHaveBeenCalledWith({ modelId: 'a' })
  expect(store.deleteProvider).not.toHaveBeenCalled()
})

it('uses model discovery and default actions for decisions without adding a chat model', async () => {
  const { wrapper, click, provider, store, defaults } = mountProviderCard()
  const models = ['first', 'second'].map(id => ({ id, name: id, upstream: id, contextWindow: 0, efforts: [] }))
  store.discover.mockResolvedValue([{ upstream: 'typesafe/jev-1.14', name: 'Jev 1.14', contextWindow: 0, modelIds: [] }])
  await wrapper.setProps({ provider: { ...provider, group: 'classifier', type: 'decision-model', models } })
  expect(wrapper.text()).toContain('firstDefault')
  await wrapper.get('[aria-label="Use second by default"]').trigger('click')
  expect(store.update).toHaveBeenCalledWith(provider.id, { decisionModels: ['second', 'first'] })
  expect(defaults.save).not.toHaveBeenCalled()
  await click('Add model')
  await flushPromises()
  const search = wrapper.get('[aria-label="Filter models"]')
  await search.setValue(' JEV ')
  expect(wrapper.find('[aria-label="Use first"]').exists()).toBe(false)
  await wrapper.get('[aria-label="Use typesafe/jev-1.14"]').trigger('click')
  await flushPromises()
  expect(store.update).toHaveBeenLastCalledWith(provider.id, { decisionModels: ['first', 'second', 'typesafe/jev-1.14'] })
  await search.setValue('')
  await wrapper.get('[aria-label="Model id for One"]').setValue('third')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(store.update).toHaveBeenLastCalledWith(provider.id, { decisionModels: ['first', 'second', 'third'] })
  expect(store.addModel).not.toHaveBeenCalled()
})

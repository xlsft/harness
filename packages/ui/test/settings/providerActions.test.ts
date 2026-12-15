// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsProviderHeader from '~/components/settings/provider/Header.vue'
import SearchCard from '~/components/settings/search/Card.vue'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import { mountProviderCard } from './providerCard'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('checks a model provider and requires a second disconnect action within four seconds', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { wrapper, click, store } = mountProviderCard()
  store.test.mockResolvedValueOnce({ ok: true, message: 'Ready' })
  await click('Test')
  await flushPromises()
  expect(store.test).toHaveBeenCalledWith('one')
  expect(wrapper.get('[role=status]').text()).toBe('Ready')
  await click('Disconnect')
  await vi.advanceTimersByTimeAsync(4000)
  expect(store.remove).not.toHaveBeenCalled()
  await click('Disconnect')
  await click('Confirm')
  await flushPromises()
  expect(store.remove.mock.calls).toEqual([['one']])
  expect(wrapper.emitted('changed')).toHaveLength(1)
  wrapper.unmount()
})

it('keeps search connection edits separate from shared actions and resets the tested status after saving', async () => {
  const { wrapper: model, store, provider } = mountProviderCard()
  const wrapper = mount(SearchCard, {
    props: { provider: { ...provider, id: 'search', group: 'search', type: 'searxng', presetId: '' }, specs: [] },
    global: {
      mocks: { tt },
      components: { UiButton, UiInput, SettingsProviderHeader },
      stubs: { SettingsProviderChoice: true, SettingsSearchOptions: true, UiIcon: true }
    }
  })
  const click = (name: string) => wrapper.findAll('button').find(button => button.text() === name)!.trigger('click')
  store.test.mockResolvedValueOnce({ ok: false, message: 'Unavailable' })
  await click('Test')
  await flushPromises()
  expect(model.text()).not.toContain('Unavailable')
  expect(wrapper.get('[role=status]').text()).toBe('Unavailable')
  await click('Edit')
  await wrapper.get('input[type=url]').setValue('https://search.example.com')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(store.update).toHaveBeenCalledWith('search', { baseUrl: 'https://search.example.com' })
  expect(wrapper.find('[role=status]').exists()).toBe(false)
  store.update.mockRejectedValueOnce(new Error('[unavailable] Retry'))
  await click('Disable')
  await flushPromises()
  expect(wrapper.emitted('error')).toEqual([['Retry']])
  expect(wrapper.emitted('changed')).toHaveLength(1)
  wrapper.unmount()
  model.unmount()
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
  await click('Models · 2')
  await flushPromises()
  expect(wrapper.findAll('label button[role=switch]')).toHaveLength(81)
  expect(wrapper.find('[aria-label="Use remote-80"]').exists()).toBe(false)
  await wrapper.get('input[aria-label="Filter models"]').setValue('model 80')
  expect(wrapper.findAll('label button[role=switch]')).toHaveLength(2)
  expect(wrapper.get('[aria-label="Use remote-80"]').attributes('aria-checked')).toBe('true')
  await wrapper.get('[aria-label="Use custom"]').trigger('click')
  expect(store.removeModel).toHaveBeenCalledWith('saved')
  await wrapper.get('input[aria-label="Filter models"]').setValue('remote-1')
  await wrapper.get('[aria-label="Use remote-1"]').trigger('click')
  expect(store.addModel).toHaveBeenCalledWith('one', { upstream: 'remote-1', name: 'Model 1', contextWindow: 1024 })
  expect(store.discover).toHaveBeenCalledOnce()
  wrapper.unmount()
})

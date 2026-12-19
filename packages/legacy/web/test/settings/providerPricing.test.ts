// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import type { ProviderModelView } from '~/lib/providers/types'
import { mountProviderCard } from './providerCard'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

async function setup() {
  const card = mountProviderCard()
  const model: ProviderModelView = {
    id: 'a', name: 'Alpha', upstream: 'alpha', contextWindow: 1024, efforts: [],
    pricing: { input: 0, output: 1.5, cacheRead: 0.1 },
    priceChangeHeld: { source: 'catalog', proposed: { input: 3, output: 7 }, heldAt: '2026-11-06T09:00:00Z' }
  }
  await card.wrapper.setProps({ provider: { ...card.provider, models: [model] } })
  await card.wrapper.get('[aria-label="Configure Alpha"]').trigger('click')
  await card.wrapper.get('button[aria-label="Price of Alpha"]').trigger('click')
  return { ...card, model, form: card.wrapper.get('form[aria-label="Price of Alpha"]') }
}

it('keeps rejected edits local and distinguishes omitted cache prices from zero', async () => {
  const { form, wrapper, store, model } = await setup()
  const inputs = form.findAll('input')
  expect(inputs.map(input => input.element.value)).toEqual(['0', '1.5', '0.1', ''])
  await inputs[2]!.setValue('')
  await inputs[3]!.setValue('0')
  store.setModelPricing.mockRejectedValueOnce(new Error('denied'))
  await form.trigger('submit')
  await flushPromises()
  expect(model.pricing).toEqual({ input: 0, output: 1.5, cacheRead: 0.1 })
  expect(wrapper.emitted('changed')).toBeUndefined()
  expect(inputs[3]!.element.value).toBe('0')
  await form.trigger('submit')
  await flushPromises()
  expect(store.setModelPricing).toHaveBeenLastCalledWith({ modelId: 'a', pricing: { input: 0, output: 1.5, cacheRead: undefined, cacheWrite: 0 } })
  expect(wrapper.find('form').exists()).toBe(false)
  expect(wrapper.emitted('changed')).toHaveLength(1)
})

it('requires a price pair unless clearing every field', async () => {
  const { form, store } = await setup()
  const inputs = form.findAll('input')
  await inputs[0]!.setValue('')
  await inputs[1]!.setValue('')
  expect(form.get('button').attributes('disabled')).toBeDefined()
  await inputs[2]!.setValue('')
  expect(form.get('button').attributes('disabled')).toBeUndefined()
  await form.trigger('submit')
  expect(store.setModelPricing).toHaveBeenCalledWith({ modelId: 'a', pricing: undefined })
})

it('accepts a held price without saving stale draft values', async () => {
  const { wrapper, click, store } = await setup()
  await click('Accept')
  await flushPromises()
  expect(store.acceptModelPriceChange).toHaveBeenCalledWith({ modelId: 'a' })
  expect(store.setModelPricing).not.toHaveBeenCalled()
  expect(wrapper.find('form').exists()).toBe(false)
  expect(wrapper.emitted('changed')).toHaveLength(1)
})

it('keeps a newly opened editor when a previous model finishes saving', async () => {
  const { form, wrapper, store, model, provider } = await setup()
  const other = { ...model, id: 'b', upstream: 'beta', name: 'Beta' }
  await wrapper.setProps({ provider: { ...provider, models: [model, other] } })
  const reply = Promise.withResolvers<undefined>()
  store.setModelPricing.mockReturnValueOnce(reply.promise)
  await form.trigger('submit')
  await wrapper.get('[aria-label="Back to models"]').trigger('click')
  await wrapper.get('[aria-label="Configure Beta"]').trigger('click')
  await wrapper.get('button[aria-label="Price of Beta"]').trigger('click')
  const editor = 'form[aria-label="Price of Beta"] input'
  await wrapper.get(editor).setValue('4')
  reply.resolve(undefined)
  await flushPromises()
  expect(wrapper.get<HTMLInputElement>(editor).element.value).toBe('4')
  expect(wrapper.emitted('changed')).toHaveLength(1)
})

it('retains a later edit to the same price field after saving the earlier amount', async () => {
  const { form, wrapper, store } = await setup()
  const pending = Promise.withResolvers<undefined>()
  store.setModelPricing.mockReturnValueOnce(pending.promise)
  await form.get('input').setValue('3')
  await form.trigger('submit')
  await form.get('input').setValue('4')
  pending.resolve(undefined)
  await flushPromises()
  expect(store.setModelPricing).toHaveBeenCalledExactlyOnceWith({ modelId: 'a', pricing: expect.objectContaining({ input: 3 }) })
  expect(wrapper.get<HTMLInputElement>('form[aria-label="Price of Alpha"] input').element.value).toBe('4')
})

it('preserves the open price draft while switching between enabled and offered models', async () => {
  const { form, click, wrapper, store } = await setup()
  store.discover.mockResolvedValue([])
  await form.get('input').setValue('8')
  await wrapper.get('[aria-label="Back to models"]').trigger('click')
  await click('Add model')
  await flushPromises()
  expect(wrapper.find('form[aria-label="Price of Alpha"]').exists()).toBe(false)
  await click('Back to models')
  await wrapper.get('[aria-label="Configure Alpha"]').trigger('click')
  expect(wrapper.get<HTMLInputElement>('form[aria-label="Price of Alpha"] input').element.value).toBe('8')
})

it('withdraws open provider editors after losing edit permission', async () => {
  const { wrapper, click, provider, model } = await setup()
  await click('Effort levels')
  await wrapper.setProps({ provider: { ...provider, models: [model], editable: false } })
  expect(wrapper.find('form[aria-label="Price of Alpha"]').exists()).toBe(false)
  expect(wrapper.find('[aria-label="Effort levels Alpha takes"]').exists()).toBe(false)
  expect(wrapper.find('[aria-label="Use Alpha by default"]').exists()).toBe(true)
})

it('retires both editors when their model leaves a populated provider', async () => {
  const { wrapper, click, form, provider, model } = await setup()
  const other = { ...model, id: 'b', name: 'Beta', upstream: 'beta' }
  await form.get('input').setValue('8')
  await click('Effort levels')
  await wrapper.setProps({ provider: { ...provider, models: [other] } })
  await wrapper.setProps({ provider: { ...provider, models: [model, other] } })
  expect(wrapper.find('form[aria-label="Price of Alpha"]').exists()).toBe(false)
  await wrapper.get('[aria-label="Configure Alpha"]').trigger('click')
  expect(wrapper.get('button[aria-label="Effort levels Alpha takes"]').attributes('aria-expanded')).toBe('false')
  await wrapper.get('button[aria-label="Price of Alpha"]').trigger('click')
  expect(wrapper.get<HTMLInputElement>('form[aria-label="Price of Alpha"] input').element.value).toBe('0')
})

it('keeps free input visible and opens pricing directly from model actions', async () => {
  const { wrapper, provider, click } = mountProviderCard()
  const model: ProviderModelView = {
    id: 'free', name: 'Free input', upstream: 'free', contextWindow: 1024, efforts: [],
    pricing: { input: 0, output: 0.5 }
  }
  await wrapper.setProps({ provider: { ...provider, models: [model] } })
  const tile = wrapper.get('[aria-label="Configure Free input"]')
  expect(tile.text()).toContain('$0 / $0.5')
  expect(wrapper.find('form').exists()).toBe(false)
  await click('Edit pricing')
  expect(wrapper.find('form[aria-label="Price of Free input"]').exists()).toBe(true)
})

it('accepts decimal commas and blocks invalid amounts in all four price fields', async () => {
  const { form, store } = await setup()
  const inputs = form.findAll('input')
  for (const field of inputs) {
    for (const invalid of ['-1', 'NaN', 'Infinity', '1,2.3', '9'.repeat(320)]) {
      await field.setValue(invalid)
      expect(form.get('button').attributes('disabled')).toBeDefined()
      await form.trigger('submit')
      expect(store.setModelPricing).not.toHaveBeenCalled()
    }
    await field.setValue('0,25')
  }
  await form.trigger('submit')
  expect(store.setModelPricing).toHaveBeenCalledWith({ modelId: 'a', pricing: { input: 0.25, output: 0.25, cacheRead: 0.25, cacheWrite: 0.25 } })
})

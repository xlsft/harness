import { createPinia } from 'pinia'
import { expect, it } from 'vitest'
import { useSessionStore } from '~/stores/session.store'
import { useSubscriptionStore } from '~/stores/subscription.store'
import { MockTransport } from '~~/test/fixtures/transport'

it('updates the picker for a personal ChatGPT connection and keeps other clients separate', async () => {
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  const subscription = useSubscriptionStore(pinia)
  const first = new MockTransport({ tick: 0 })
  session.transport = first
  const { signal } = new AbortController()
  expect((await subscription.read(signal)).connected).toBe(false)
  await subscription.connect(signal)
  expect(session.models.some(model => model.id === 'local:chatgpt/test')).toBe(true)
  session.transport = new MockTransport({ tick: 0 })
  expect((await subscription.read(signal)).connected).toBe(false)
  session.transport = first
  expect((await subscription.read(signal)).connected).toBe(true)
  await subscription.disconnect(signal)
  expect(session.models.some(model => model.id === 'local:chatgpt/test')).toBe(false)
})

it('refreshes personal plan models without changing the ChatGPT connection', async () => {
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  session.transport = new MockTransport({ tick: 0 })
  const subscription = useSubscriptionStore(pinia)
  const { signal } = new AbortController()
  await subscription.connect(signal)
  const authorize = () => expect.fail('Key authentication must not launch a browser')
  await subscription.add({ providerId: 'kimi-code-global', apiKey: 'test' }, signal, authorize)
  expect((await subscription.list(signal)).providers.find(p => p.id === 'kimi-code-global')?.connected).toBe(true)
  expect(session.models.some(model => model.id === 'local:kimi-code-global/test')).toBe(true)
  await subscription.remove('kimi-code-global', signal)
  expect(session.models.some(model => model.id === 'local:kimi-code-global/test')).toBe(false)
  expect((await subscription.read(signal)).connected).toBe(true)
})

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

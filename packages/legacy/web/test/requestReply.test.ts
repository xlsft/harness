import { createPinia, setActivePinia } from 'pinia'
import { effectScope, reactive } from 'vue'
import { expect, it, vi } from 'vitest'
import { useSessionStore } from '~/stores/session.store'
import { useRecoveryStore } from '~/stores/recovery.store'
import { useRequestReply } from '~/composables/transcript/useRequestReply'
import { MockTransport } from '~~/test/fixtures/transport'

function setup() {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = new MockTransport()
  const scope = effectScope()
  const item = reactive({ id: 'ask', state: 'pending' })
  const reply = scope.run(() => useRequestReply(() => item))!
  return { scope, item, reply, recovery: useRecoveryStore(), session }
}

it('keeps the decision locked until resolution and sends the same reply on confirmation', async () => {
  const { scope, reply, recovery } = setup()
  const send = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
  const result = reply.send('Allow once', send)
  await vi.waitFor(() => expect(recovery.active?.explanation).toBe('Allow once'))
  await reply.send('Deny', send)
  expect(send).toHaveBeenCalledOnce()
  await recovery.confirm()
  await result
  await reply.send('Deny', send)
  expect(send).toHaveBeenCalledTimes(2)
  scope.stop()
})

it('withdraws a retry when another client resolved the request', async () => {
  const { scope, item, reply, recovery } = setup()
  const send = vi.fn().mockRejectedValue(new Error('offline'))
  const result = reply.send('Changes', send)
  await vi.waitFor(() => expect(recovery.active).toBeDefined())
  item.state = 'resolved'
  await result
  expect(recovery.active).toBeUndefined()
  expect(send).toHaveBeenCalledOnce()
  scope.stop()
})

it('reports a permanent refusal inline and lets the user correct the answer', async () => {
  const { scope, reply, recovery } = setup()
  await reply.send('Changes', vi.fn().mockRejectedValue(new Error('invalid comment')))
  expect(reply.error.value).toBe('invalid comment')
  expect(reply.busy.value).toBe(false)
  expect(recovery.active).toBeUndefined()
  scope.stop()
})

import { createPinia, setActivePinia } from 'pinia'
import { effectScope, markRaw } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { usePreferenceFields } from '~/composables/settings/usePreferenceFields'
import { usePreferencesStore } from '~/stores/preferences.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

function setup() {
  setActivePinia(createPinia())
  const session = useSessionStore()
  const client = markRaw(new MockTransport())
  session.transport = client
  const read = vi.spyOn(client, 'getUserPreferences')
  const scope = effectScope()
  const context = scope.run(() => usePreferenceFields({ autoCompactPct: 95 }))!
  const pull = scope.run(() => usePreferenceFields({ contribution: true, prMonitorWakesPerHour: 30 }))!
  return { scope, context, pull, read, client, session }
}

it('shares one transport read while keeping simultaneous edits and errors independent', async () => {
  const { scope, context, pull, read, client } = setup()
  await flushPromises()
  expect(read).toHaveBeenCalledOnce()
  const rejected = Promise.withResolvers<never>()
  const update = vi.spyOn(client, 'updateUserPreferences').mockReturnValueOnce(rejected.promise)
  const first = pull.save('contribution', false)
  await pull.save('contribution', false)
  await pull.save('prMonitorWakesPerHour', 8)
  await context.save('autoCompactPct', 75)
  expect(update.mock.calls.map(([patch]) => patch)).toEqual([{ contribution: false }, { prMonitorWakesPerHour: 8 }, { autoCompactPct: 75 }])
  rejected.reject(new Error('[denied] Not saved'))
  await first
  expect(pull.form).toEqual({ contribution: true, prMonitorWakesPerHour: 8 })
  expect(pull.error.value).toBe('Not saved')
  expect(context.error.value).toBeFalsy()
  scope.stop()
})

it('a late refusal cannot revert a change made on the next server', async () => {
  const { scope, pull, client, session } = setup()
  await flushPromises()
  const delayed = Promise.withResolvers<never>()
  vi.spyOn(client, 'updateUserPreferences').mockReturnValueOnce(delayed.promise)
  const old = pull.save('contribution', false)
  session.transport = markRaw(new MockTransport())
  await flushPromises()
  await pull.save('contribution', false)
  delayed.reject(new Error('previous server'))
  await old
  expect(pull.form.contribution).toBe(false)
  expect(pull.error.value).toBeFalsy()
  scope.stop()
})

it('starts a fresh read after reconnecting with the same client', async () => {
  setActivePinia(createPinia())
  const session = useSessionStore()
  const client = markRaw(new MockTransport())
  session.transport = client
  const preferences = usePreferencesStore()
  const initial = await client.getUserPreferences()
  const delayed = Promise.withResolvers<typeof initial>()
  const read = vi.spyOn(client, 'getUserPreferences').mockReturnValueOnce(delayed.promise)
  const old = preferences.read()
  session.transport = null
  session.transport = client
  const current = preferences.read()
  delayed.resolve({ ...initial, contribution: !initial.contribution })
  await old
  expect(read).toHaveBeenCalledTimes(2)
  expect(await current).toEqual(initial)
})

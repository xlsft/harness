import { expect, it } from 'vitest'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

it('clears the local failure only when the next action succeeds', async () => {
  const { run, error } = useSettingsAction()
  expect(await run(() => Promise.reject(new Error('[invalid_argument] Wrong format')))).toBe(false)
  expect(error.value).toBe('Wrong format')
  expect(await run(async () => true)).toBe(true)
  expect(error.value).toBe('')
})

it('keeps each result while an older completion cannot erase a newer failure', async () => {
  const { run, error } = useSettingsAction()
  const first = Promise.withResolvers<undefined>()
  const pending = run(() => first.promise)
  expect(await run(() => Promise.reject(new Error('Busy')))).toBe(false)
  first.resolve(undefined)
  expect(await pending).toBe(true)
  expect(error.value).toBe('Busy')
})

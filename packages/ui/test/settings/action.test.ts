import { expect, it } from 'vitest'
import { useSettingsAction } from '~/composables/useSettingsAction'

it('clears the local failure only when the next action succeeds', async () => {
  const { run, error } = useSettingsAction()
  expect(await run(() => Promise.reject(new Error('[invalid_argument] Wrong format')))).toBe(false)
  expect(error.value).toBe('Wrong format')
  expect(await run(async () => true)).toBe(true)
  expect(error.value).toBe('')
})

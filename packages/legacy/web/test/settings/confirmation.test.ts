import { ref } from 'vue'
import { expect, it } from 'vitest'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'

it('confirms exactly one activation of the current target', () => {
  const { confirming, confirmAction } = useActionConfirmation()
  expect(confirmAction('a')).toBe(false)
  expect(confirmAction('b')).toBe(false)
  expect(confirming.value).toBe('b')
  expect(confirmAction('b')).toBe(true)
  expect(confirming.value).toBe('')
  expect(confirmAction('b')).toBe(false)
  expect(confirmAction('')).toBe(false)
})

it('shares one pending action across sections of the same form', () => {
  const active = ref('')
  const account = useActionConfirmation(active)
  const device = useActionConfirmation(active)
  expect(account.confirmAction('disable:one')).toBe(false)
  expect(device.confirmAction('revoke:one')).toBe(false)
  expect(account.confirmAction('disable:one')).toBe(false)
})

import { afterEach, expect, it, vi } from 'vitest'
import { newUuid } from '~~/modules/platform/identity'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('uses the host UUID and distinguishes fallback IDs issued in the same millisecond', () => {
  vi.stubGlobal('crypto', { randomUUID: () => 'host-id' })
  expect(newUuid()).toBe('host-id')
  vi.stubGlobal('crypto', undefined)
  vi.spyOn(Date, 'now').mockReturnValue(123)
  const first = newUuid()
  expect(first).toMatch(/^ui-123-\d+$/)
  expect(newUuid()).not.toBe(first)
})

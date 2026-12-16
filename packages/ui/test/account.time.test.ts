import { afterEach, expect, it, vi } from 'vitest'
import { formatAccountActivity, formatAccountDate, formatDirectoryAge } from '~/lib/account/time'

afterEach(() => vi.restoreAllMocks())

it('preserves the browser locale for profiles and the explicit directory locale', () => {
  const render = vi.spyOn(Date.prototype, 'toLocaleDateString')
  const iso = '2026-01-02T12:00:00Z'
  const options = { year: 'numeric', month: 'short', day: 'numeric' }
  formatAccountDate(iso)
  formatAccountDate(iso, 'en-US')
  expect(render.mock.calls).toEqual([[undefined, options], ['en-US', options]])
  expect(formatAccountDate('')).toBe('—')
})

it('keeps distinct missing values and short labels in the directory', () => {
  expect(formatDirectoryAge('')).toBe('never')
  expect(formatDirectoryAge(new Date(Date.now() - 120_000).toISOString())).toBe('2m')
  expect(formatAccountActivity('', 'profile')).toBe('never')
  expect(formatAccountActivity('', 'usage')).toBe('—')
})

it.each([
  [-10, 'just now', '1 min ago'],
  [89, 'just now', '1 min ago'],
  [90, '2 min ago', '2 min ago'],
  [3599, '60 min ago', '60 min ago'],
  [3600, '1 h ago', '1 h ago'],
  [86400, '1 d ago', '1 d ago'],
  [30 * 86400, 'date', '30 d ago']
] as const)('keeps the rounding and units for %i seconds of inactivity', (seconds, profile, usage) => {
  const now = Date.now()
  vi.spyOn(Date, 'now').mockReturnValue(now)
  const iso = new Date(now - seconds * 1000).toISOString()
  expect(formatAccountActivity(iso, 'profile')).toBe(profile === 'date' ? formatAccountDate(iso) : profile)
  expect(formatAccountActivity(iso, 'usage')).toBe(usage)
})

import { describe, expect, it } from 'vitest'
import { errorText } from '~/lib/error'

describe('error text', () => {
  it('removes only a leading RPC status', () => {
    expect(errorText(new Error('[not_found] Missing [folder]'))).toBe('Missing [folder]')
    expect(errorText(new Error('Missing [folder]'))).toBe('Missing [folder]')
  })

  it('preserves the existing fallback for non-error values', () => {
    expect(errorText('Offline')).toBe('Offline')
    expect(errorText(404)).toBe('404')
  })
})

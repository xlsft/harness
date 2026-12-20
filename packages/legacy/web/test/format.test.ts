import { describe, expect, it } from 'vitest'
import { formatTokens, resolveInputTokens } from '~/utils/format'

describe('turn input tokens', () => {
  it('counts writes on a cold cache and reads on a warm cache', () => {
    expect(formatTokens(resolveInputTokens(4, 0, 8192))).toBe('8.2k')
    expect(resolveInputTokens(4, 8192, 0)).toBe(8196)
    expect(resolveInputTokens(0, 0, 8192)).toBe(8192)
    expect(resolveInputTokens(4, 0, 0)).toBe(4)
  })
})

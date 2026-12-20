import { describe, expect, it } from 'vitest'
import { formatCost, formatTokens, resolveInputTokens } from '~/utils/format'

describe('turn input tokens', () => {
  it('counts writes on a cold cache and reads on a warm cache', () => {
    expect(formatTokens(resolveInputTokens(4, 0, 8192))).toBe('8.2k')
    expect(resolveInputTokens(4, 8192, 0)).toBe(8196)
    expect(resolveInputTokens(0, 0, 8192)).toBe(8192)
    expect(resolveInputTokens(4, 0, 0)).toBe(4)
  })
})

describe('turn cost', () => {
  it('distinguishes a free turn from a charge below one cent', () => {
    expect(formatCost(0)).toBe('$0.00')
    expect(formatCost(0.0001)).toBe('<$0.01')
    expect(formatCost(0.0099)).toBe('<$0.01')
    expect(formatCost(0.01)).toBe('$0.01')
    expect(formatCost(1.234)).toBe('$1.23')
  })
})

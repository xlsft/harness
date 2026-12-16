import type { UsageTotals } from './types'

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })
/** @returns A compact chart or table label for the supplied token count. */
export const tokens = (n: number) => n < 1000 ? String(n) : compact.format(n)
/** @returns The supplied USD amount with precision based on its magnitude. */
export const money = (n: number) => n === 0 ? '$0' : n < 0.01 ? '<$0.01' : `$${n.toFixed(n < 10 ? 2 : n < 1000 ? 1 : 0)}`
/** @returns The priced portion of the supplied totals, marking partial or unavailable costs. */
export function cost(t: UsageTotals) {
  if (t.costUsd === 0 && t.unpricedTokens === t.totalTokens) return '—'
  return money(t.costUsd) + (t.unpricedTokens > 0 ? '+' : '')
}

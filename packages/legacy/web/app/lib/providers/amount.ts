/**
 * @param raw User-entered amount with a decimal comma or point.
 * @returns A nonnegative amount, undefined for blank input or null for invalid input.
 */
export function parseAmount(raw?: string) {
  const input = raw?.trim()
  if (!input) return undefined
  if (!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(input)) return null
  const value = Number(input.replace(',', '.'))
  return Number.isFinite(value) ? value : null
}

/**
 * @param key Navigation key accepted by the caller.
 * @param current Active row, or -1 when focus starts outside the list.
 * @param count Number of available rows after skipping disabled choices.
 * @returns The next index, or undefined for an empty list or unrelated key.
 */
export function resolveListIndex(key: string, current: number, count: number): number | undefined {
  if (!count) return
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (key === 'ArrowDown' || key === 'ArrowRight') return (current + 1) % count
  if (key === 'ArrowUp' || key === 'ArrowLeft') return current < 0 ? count - 1 : (current + count - 1) % count
}

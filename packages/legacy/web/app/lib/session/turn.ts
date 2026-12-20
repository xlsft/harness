import type { TranscriptItem } from './types'

/**
 * Resolve the transcript boundaries shared by retry, answer playback, copy and fork.
 * @param items Session history in event order, including rows outside the visible window.
 * @param turnId ID of the turn footer.
 * @returns The preceding prompt, assistant text and the first message excluded from a fork.
 */
export function resolveTurn(items: readonly TranscriptItem[], turnId: string) {
  const end = items.findIndex(item => (item.kind === 'turn' || item.kind === 'notice') && item.id === turnId)
  let start = end
  while (start > 0 && items[start - 1]!.kind !== 'user') start--
  const prompt = items[start - 1]

  return {
    prompt: prompt?.kind === 'user' ? prompt : undefined,

    get answer(): string {
      const parts: string[] = []
      for (let i = start; i < end; i++) {
        const item = items[i]!
        if (item.kind !== 'assistant') continue
        for (const block of item.blocks) {
          if (block.type === 'text') parts.push(block.text)
        }
      }
      return parts.join('\n\n')
    },

    get forkBeforeId(): string | undefined {
      for (let i = end + 1; i < items.length; i++) {
        const item = items[i]!
        if (item.kind === 'user') return item.id
      }
      return undefined
    }
  }
}

/**
 * Project only explicit retries onto the original answer, keeping source IDs for actions.
 * @param items Unmodified session events in delivery order.
 * @param retries Mapping from retry delivery IDs to the original turn footer.
 * @param selected Visible version per original footer, defaulting to the newest.
 * @returns Visible transcript and controls keyed by the displayed footer ID.
 */
export function resolveVersions(items: TranscriptItem[], retries: Record<string, string>, selected: Record<string, number>) {
  const controls = new Map<string, { root: string, index: number, count: number }>()
  if (!Object.keys(retries).length) return { items, controls }
  const groups = new Map<string, { start: number, end: number, footer?: string }[]>()
  const roots = new Set(Object.values(retries))
  let start = 0
  for (const [index, item] of items.entries()) {
    if (item.kind === 'user') {
      const client = item.clientIds?.length === 1 ? item.clientIds[0] : undefined
      const root = client ? retries[client] : retries['user:' + item.id]
      const group = root && groups.get(root)
      if (group) {
        let end = index + 1
        while (end < items.length && items[end]!.kind !== 'turn' && items[end]!.kind !== 'user') end++
        const footer = items[end]
        group.push({ start: index, end: footer?.kind === 'turn' ? end + 1 : end, footer: footer?.kind === 'turn' ? footer.id : undefined })
      }
      start = index + 1
    }
    if (item.kind === 'turn') {
      if (roots.has(item.id)) groups.set(item.id, [{ start, end: index + 1, footer: item.id }])
      start = index + 1
    }
  }
  const replacements = new Map<number, { end: number, content: TranscriptItem[] }>()
  for (const [root, versions] of groups) {
    if (versions.length < 2) continue
    const index = selected[root] ?? versions.length - 1
    const current = versions[index]
    if (!current) continue
    if (current.footer) controls.set(current.footer, { root, index, count: versions.length })
    const first = versions[0]!
    const content = items.slice(current.start + (index ? 1 : 0), current.end)
    replacements.set(first.start, { end: first.end, content })
    for (const retry of versions.slice(1)) replacements.set(retry.start, { end: retry.end, content: [] })
  }
  const visible: TranscriptItem[] = []
  for (let i = 0; i < items.length;) {
    const replacement = replacements.get(i)
    if (!replacement) visible.push(items[i++]!)
    else {
      visible.push(...replacement.content)
      i = replacement.end
    }
  }
  return { items: visible, controls }
}

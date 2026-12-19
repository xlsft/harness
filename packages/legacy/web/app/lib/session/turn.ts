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

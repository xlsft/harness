/** Text offsets survive replacement of the Markdown renderer's inline elements. */
export type Passage = { key: string, start: number, text: string }

/**
 * @param range Selection inside one transcript block.
 * @returns A stable location for the exact occurrence, independent of formatting.
 */
export function resolvePassage(range: Range): Passage | undefined {
  const node = range.commonAncestorContainer
  const block = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-passage]')
  if (!block?.dataset.passage) return
  const before = document.createRange()
  before.selectNodeContents(block)
  before.setEnd(range.startContainer, range.startOffset)
  return { key: block.dataset.passage, start: before.toString().length, text: range.toString() }
}

/**
 * @param root Mounted transcript.
 * @param passage Original block and selected text.
 * @returns The selection only while its source still matches.
 */
export function createPassageRange(root: HTMLElement, passage: Passage) {
  const block = root.querySelector(`[data-passage="${CSS.escape(passage.key)}"]`)
  if (!block || block.textContent.slice(passage.start, passage.start + passage.text.length) !== passage.text) return
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let offset = 0
  const end = passage.start + passage.text.length
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const next = offset + (node.textContent?.length ?? 0)
    if (offset <= passage.start && passage.start < next) range.setStart(node, passage.start - offset)
    if (end <= next) {
      range.setEnd(node, end - offset)
      return range
    }
    offset = next
  }
}

type Location = { passage?: Passage, range?: Range, quote: string }

/** Keep draft positions in this tab, excluding live DOM ranges and message bodies. */
export const passages = {
  restore(session: string) {
    const locations: Location[] = []
    try {
      const saved = JSON.parse(sessionStorage.getItem('harness-passages:' + session) ?? '[]')
      if (!Array.isArray(saved)) return locations
      for (const [index, entry] of saved.entries()) {
        const passage = entry?.passage
        if (typeof entry?.quote !== 'string' || typeof passage?.key !== 'string' || typeof passage.text !== 'string' || !Number.isSafeInteger(passage.start) || passage.start < 0) continue
        locations[index] = { quote: entry.quote, passage }
      }
    } catch {
      // Drafts remain editable even when the browser cannot restore their highlights.
      return locations
    }
    return locations
  },
  persist(session: string, locations: Location[]) {
    try {
      const storageKey = 'harness-passages:' + session
      const saved = locations.map(({ quote, passage }) => passage ? { quote, passage } : undefined)
      if (saved.some(Boolean)) sessionStorage.setItem(storageKey, JSON.stringify(saved))
      else sessionStorage.removeItem(storageKey)
    } catch {
      // Storage quotas do not prevent in-memory selection or delivery.
      return
    }
  }
}

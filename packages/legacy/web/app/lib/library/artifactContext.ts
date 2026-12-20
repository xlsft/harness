/** A viewer reference retained verbatim for draft storage and delivery to the agent. */
export interface ArtifactContext {
  source: string
  title: string
  version: string
  selection: string
}

/**
 * @param text Draft or delivered message, possibly merged with an existing draft.
 * @returns Viewer references and the remaining editable paragraphs.
 */
export function resolveArtifactContext(text: string) {
  const cards: ArtifactContext[] = []
  if (!text.includes('> Artifact art_')) return { cards, body: text }
  const paragraphs = text.split('\n\n')
  const remaining = paragraphs.filter((source) => {
    const match = /^> Artifact art_[\w-]+ · v([1-9]\d*) · ([^\n]+)((?:\n> [^\n]*)*)$/.exec(source)
    if (!match) return true
    cards.push({
      source, version: match[1]!, title: match[2]!,
      selection: match[3]!.slice(3).replaceAll('\n> ', '\n')
    })
    return false
  })
  // A viewer appends a blank paragraph for the question, even when a draft already exists.
  if (cards.length && !paragraphs.at(-1) && paragraphs.at(-2) === cards.at(-1)?.source) remaining.pop()
  return { cards, body: remaining.join('\n\n') }
}

/**
 * @param cards References still attached to the message.
 * @param body Editable message without the references.
 * @returns The full draft, including the original version identifiers and excerpts.
 */
export function composeArtifactDraft(cards: ArtifactContext[], body: string) {
  return [...cards.map(card => card.source), body].join('\n\n')
}

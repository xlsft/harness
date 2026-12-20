/** A quoted passage and the user's optional response in a message draft. */
export type Annotation = { quote: string, comment: string }

/**
 * @param draft Message including any quoted annotations.
 * @returns Editable text and numbered annotations, including restored queue entries.
 */
export function resolveAnnotations(draft: string) {
  const notes: Annotation[] = []
  if (!draft.includes('> Annotation ')) return { notes, body: draft }
  const body = draft.split('\n\n').filter((part) => {
    const match = /^> Annotation [1-9]\d*\n> ([^\n]+(?:\n> [^\n]*)*)(?:\nComment: ([^\n]+(?:\n {2}[^\n]*)*))?$/.exec(part)
    if (!match) return true
    notes.push({ quote: match[1]!.replaceAll('\n> ', '\n'), comment: match[2]?.replaceAll('\n  ', '\n') ?? '' })
    return false
  }).join('\n\n')
  return { notes, body }
}

/**
 * @param notes Ordered responses to transcript selections.
 * @param body Remaining draft, including artifact references.
 * @returns Readable Markdown shared by storage, delivery and retry.
 */
export function composeAnnotations(notes: Annotation[], body: string) {
  const paragraphs = notes.map(({ quote, comment }, index) => {
    const source = `> Annotation ${index + 1}\n> ${quote.replaceAll('\n', '\n> ')}`
    return comment ? `${source}\nComment: ${comment.replaceAll('\n', '\n  ')}` : source
  })
  return [...paragraphs, body].join('\n\n')
}

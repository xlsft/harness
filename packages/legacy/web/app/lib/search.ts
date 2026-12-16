/** Ordered palette tabs. Only dedicated scopes accept an @ prefix. */
export const SEARCH_KINDS = ['all', 'sessions', 'code', 'projects', 'artifacts'] as const

/** A selectable global search scope. */
export type SearchKind = typeof SEARCH_KINDS[number]

/** A query without its recognized scope prefix, or ordinary text for the selected tab. */
export interface SearchQuery {
  kind: SearchKind | null
  text: string
}

/**
 * @param raw User input or a prefilled search from another screen.
 * @returns The requested scope and trimmed query, preserving unknown prefixes.
 */
export function parseSearchQuery(raw: string): SearchQuery {
  const text = raw.trim()
  const prefix = /^@(\S+)/.exec(text)?.[1]?.toLowerCase()
  const kind = SEARCH_KINDS.find(value => value !== 'all' && value === prefix)
  if (!kind) return { kind: null, text }
  return { kind, text: text.slice(kind.length + 1).trimStart() }
}

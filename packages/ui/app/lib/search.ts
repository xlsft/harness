// The global search's kinds and its `@` contexts: `@artifacts report` searches artifacts only, without the prefix
// being part of the text. A screen opens the search on a context (the catalog asks for `@artifacts `), and typing the
// prefix does the same.

export type SearchKind = 'all' | 'sessions' | 'code' | 'projects' | 'artifacts'

export interface SearchQuery {
  // The kind the `@` prefix names, or null for the tab the user chose.
  kind: SearchKind | null
  // What to search for, without the prefix.
  text: string
}

const CONTEXT = /^\s*@(sessions|code|projects|artifacts)(?:\s+([\s\S]*))?$/i

export function parseSearchQuery(raw: string): SearchQuery {
  const m = CONTEXT.exec(raw)
  if (!m) return { kind: null, text: raw.trim() }
  return { kind: m[1]!.toLowerCase() as SearchKind, text: (m[2] ?? '').trim() }
}
